export default () => ({
  db: { url: process.env.DATABASE_URL ?? 'postgres://richmarket:richmarket@localhost:5432/richmarket' },
  port: parseInt(process.env.PORT ?? '3000', 10),
  jwt: { secret: process.env.JWT_SECRET, refreshTtlDays: parseInt(process.env.JWT_REFRESH_TTL_DAYS ?? '14', 10) },
  toss: { secretKey: process.env.TOSS_SECRET_KEY, clientKey: process.env.TOSS_CLIENT_KEY, webhookSecret: process.env.TOSS_WEBHOOK_SIGNATURE_SECRET },
  solapi: {
    apiKey: process.env.SOLAPI_API_KEY,
    apiSecret: process.env.SOLAPI_API_SECRET,
    pfId: process.env.SOLAPI_PF_ID,
    senderNo: process.env.SOLAPI_SENDER_NO,
  },
  erp: { baseUrl: process.env.ERP_BASE_URL, apiKey: process.env.ERP_API_KEY, webhookSecret: process.env.ERP_WEBHOOK_SECRET },
  settlement: { commissionRate: 0.10, payoutDays: 7 }, // 수수료 10% · D+7 (설계서 7장)
});
