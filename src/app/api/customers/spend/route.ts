import { NextRequest, NextResponse } from "next/server";
import { customerSpend } from "@/lib/customer-spend";

/** สรุปยอดจ่าย/ส่วนลด/บริการที่ใช้ของลูกค้า 1 คน — หลังบ้านเท่านั้น (middleware) */
export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  const [{ listInvoices }, { listFinance }, { listMemberTopups }] = await Promise.all([
    import("@/lib/invoices-store"),
    import("@/lib/finance-store"),
    import("@/lib/customers-store"),
  ]);
  const [invoices, finance, topups] = await Promise.all([
    listInvoices(id),
    listFinance(),
    listMemberTopups(id),
  ]);
  return NextResponse.json({ spend: customerSpend(invoices, finance, topups, id) });
}
