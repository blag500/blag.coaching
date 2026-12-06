-- 155_zs_email_otp.sql — кодът по имейл, докато SMS-ът чака (06.12.2026).
--
-- Twilio пробният акаунт праща само готови шаблони (572006); зареждането е
-- отложено. ZS_SMS = email праща кода през Resend. Имейлът потвърждава имейла,
-- не телефона — само за пробния период, преди отварянето минаваме на SMS.
alter table public.zs_customers add column if not exists email text;
alter table public.zs_otp add column if not exists email text;
