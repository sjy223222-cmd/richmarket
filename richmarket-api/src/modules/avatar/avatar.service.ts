import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { ConfigService } from '@nestjs/config';

const SKINS: Record<string, string> = {
  light: '밝고 화사한 피부톤', natural: '자연스러운 피부톤',
  tan: '건강한 갈색 피부톤', warm: '따뜻한 황톳기 피부톤',
};
const FACES: Record<string, string> = {
  oval: '갸름한 계란형 얼굴', round: '둥근 얼굴형',
  square: '각진 턱선의 얼굴형', heart: '하트형 얼굴',
};
const HAIRS: Record<string, string> = {
  wave_long: '어깨 아래로 떨어지는 웨이브 장발', straight_long: '스트레이트 롱헤어',
  short: '깔끔한 스포츠컷 숏헤어', bob: '단정한 단발 컷',
  curly: '자연스러운 곱슬 중단발', ponytail: '단정한 포니테일',
};
const SEED_FEMALE = 'https://www.genspark.ai/api/files/s/YZtXiEaF';
const SEED_MALE = 'https://www.genspark.ai/api/files/s/OPK1xgSM';

@Injectable()
export class AvatarService {
  private pool: Pool;
  constructor(private config: ConfigService) { this.pool = new Pool({ connectionString: config.get<string>('db.url') }); }

  buildPrompt(a: any): string {
    return [
      '전신 풀샷 패션 모델 사진,',
      a.gender === 'male' ? '한국 남성,' : '한국 여성,',
      `키 ${a.height_cm || 165}cm 몸무게 ${a.weight_kg || 55}kg,`,
      a.bust_cm ? `가슴둘레 ${a.bust_cm}cm,` : null,
      a.waist_cm ? `허리둘레 ${a.waist_cm}cm,` : null,
      a.thigh_cm ? `허벅지둘레 ${a.thigh_cm}cm,` : null,
      a.skin ? (SKINS[a.skin] || a.skin) + ',' : null,
      a.face ? (FACES[a.face] || a.face) + ',' : null,
      a.hair ? (HAIRS[a.hair] || a.hair) + ',' : null,
      a.shoe_mm ? `발사이즈 ${a.shoe_mm}mm,` : null,
      '중립적 회색 스튜디오 배경, 정면 전신샷, 상업 패션 룩북 촬영 스타일',
    ].filter(Boolean).join(' ');
  }

  async mine(userId: number) {
    return (await this.pool.query(
      'SELECT * FROM avatars WHERE user_id=$1 ORDER BY created_at DESC LIMIT 20', [userId])).rows;
  }

  async create(userId: number, dto: any) {
    const h = Number(dto.height_cm), w = Number(dto.weight_kg);
    if (!h || h < 100 || h > 230) throw new BadRequestException('키(cm)를 확인해 주세요');
    if (!w || w < 25 || w > 250) throw new BadRequestException('몸무게(kg)를 확인해 주세요');
    const forNum = (v: any, lo: number, hi: number) => {
      const n = Number(v); if (!v || isNaN(n)) return null;
      if (n < lo || n > hi) throw new BadRequestException('실측 수치를 확인해 주세요');
      return Math.round(n);
    };
    const bust = forNum(dto.bust_cm, 50, 200), waist = forNum(dto.waist_cm, 40, 200);
    const thigh = forNum(dto.thigh_cm, 25, 120), shoe = forNum(dto.shoe_mm, 180, 330);
    const gender = dto.gender === 'male' ? 'male' : 'female';
    const prompt = this.buildPrompt({ ...dto, gender, height_cm: h, weight_kg: w, bust_cm: bust, waist_cm: waist, thigh_cm: thigh, shoe_mm: shoe });
    const seed = gender === 'male' ? SEED_MALE : SEED_FEMALE;
    const { rows } = await this.pool.query(
      `INSERT INTO avatars (user_id, name, gender, skin, face, hair, height_cm, weight_kg, bust_cm, waist_cm, thigh_cm, shoe_mm, seed_url, prompt)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
      [userId, dto.name || '내 아바타', gender, dto.skin || '', dto.face || '', dto.hair || '',
       h, w, bust, waist, thigh, shoe, seed, prompt]);
    return { avatar: rows[0], prompt, mode: 'simulation' };
  }

  async get(id: number, userId: number, role: string) {
    const av = (await this.pool.query('SELECT * FROM avatars WHERE id=$1', [id])).rows[0];
    if (!av) throw new NotFoundException('아바타를 찾을 수 없습니다');
    if (Number(av.user_id) !== Number(userId) && role !== 'admin') throw new ForbiddenException('내 아바타가 아닙니다');
    return av;
  }

  async tryon(id: number, userId: number, dto: any) {
    const av = await this.get(id, userId, 'user');
    if (!dto.productName) throw new BadRequestException('상품명이 필요합니다');
    const { rows } = await this.pool.query(
      `INSERT INTO tryons (avatar_id, product_id, product_name, mode) VALUES ($1,$2,$3,'simulation') RETURNING *`,
      [id, dto.productId || null, String(dto.productName).slice(0, 200)]);
    return { tryon: rows[0], avatar: av, mode: 'simulation' };
  }

  async history(id: number, userId: number) {
    await this.get(id, userId, 'user');
    return (await this.pool.query(
      'SELECT * FROM tryons WHERE avatar_id=$1 ORDER BY created_at DESC LIMIT 30', [id])).rows;
  }
}
