import { INVOICE_LABEL, type InvoiceStatus } from "@/lib/field-services/invoices-core";
import { Tag } from "./ui";

const TONE = { received: "wait", accepted: "good", returned: "bad", withdrawn: "plain", paid: "good" } as const;

export const InvoiceTag = ({ status }: { status: string }) => <Tag tone={TONE[status as InvoiceStatus]}>{INVOICE_LABEL[status as InvoiceStatus]}</Tag>;
