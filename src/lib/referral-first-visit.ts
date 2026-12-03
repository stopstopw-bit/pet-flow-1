import { getSiteConfig } from "./config-store";
import { isFeatureOn } from "./features";
import { referralReward } from "./referral";
import { issueCoupon, listCustomerCoupons } from "./coupons-store";
import { getCustomer } from "./customers-store";
import { pushLineMessage } from "./line";
import { buildReferralRewardCard } from "./notice-cards";
import { formatBookingTelegram, sendTelegram } from "./telegram";

/**
 * หลังปิดบิล (รับชำระครบ) — ถ้าลูกค้าคนนี้มีคนชวนมา และยังไม่เคยได้รางวัล → แจกคูปองคนละใบ
 * ใช้ทั้งปุ่ม "รับชำระเงิน" หลังร้าน และบอทตรวจสลิปใน LINE (ย้ายออกมาจาก /api/invoices)
 */
export async function rewardReferralOnFirstVisit(
  customer: { id: string; name: string; referredBy?: string } | null | undefined
) {
  // ── ชวนเพื่อน: จ่ายคูปอง x2 (คนละใบ ตามที่ร้านตั้ง) เมื่อเพื่อน "มาใช้บริการครั้งแรก" ──
  // (ตอนสมัครแค่บันทึก referredBy ไว้ ยังไม่จ่าย เพื่อกันปั๊มบัญชีปลอมรับคูปอง)
  // ร้านปิด "ชวนเพื่อนรับคูปอง" (หรือปิดคูปองทั้งหมด) ในตั้งค่า = ไม่แจกคูปอง
  const refCfg = customer?.referredBy ? await getSiteConfig() : null;
  if (customer?.referredBy && isFeatureOn(refCfg, "referral")) {
    try {
      const reward = referralReward(refCfg);
      const REWARD_TAG = "มาใช้บริการครั้งแรก";
      const mine = await listCustomerCoupons(customer.id);
      // ตั้งแต่ 2026-10-23 คูปองออกทันทีตอนสมัครด้วยโค้ด (reason มีคำว่า "เพื่อนแนะนำ") —
      // ส่วนนี้เหลือไว้จ่ายให้คนที่สมัครผ่านลิงก์ก่อนหน้านั้นและยังไม่เคยได้
      const alreadyRewarded = mine.some(
        (c) => c.reason.includes(REWARD_TAG) || c.reason.includes("เพื่อนแนะนำ")
      );
      if (!alreadyRewarded) {
        const referrer = await getCustomer(customer.referredBy);
        if (referrer && referrer.id !== customer.id) {
          await issueCoupon({
            customerId: customer.id,
            amount: reward.amount,
            reason: `🎁 ${REWARD_TAG} (เพื่อนแนะนำ)`,
            expiresInDays: reward.expiresInDays,
          });
          await issueCoupon({
            customerId: referrer.id,
            amount: reward.amount,
            reason: `🎉 เพื่อนที่คุณชวน (${customer.name}) ${REWARD_TAG}แล้ว`,
            expiresInDays: reward.expiresInDays,
          });
          if (referrer.lineUserId) {
            await pushLineMessage(referrer.lineUserId, [
              await buildReferralRewardCard("visit", reward, await getSiteConfig()),
            ]);
          }
          await sendTelegram(
            formatBookingTelegram(`🎁 ชวนเพื่อนสำเร็จ (จ่ายคูปอง ${reward.amount}฿ x2)`, {
              คนชวน: referrer.name,
              เพื่อนที่ชวนมา: customer.name,
              เหตุ: "เพื่อนมาใช้บริการครั้งแรก",
            })
          );
        }
      }
    } catch (e) {
      console.error("referral reward on first visit failed:", e);
    }
  }
}
