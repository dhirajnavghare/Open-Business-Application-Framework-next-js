import { recoveryConfigSchema } from "@/core/config/modules";

export type RecoveryConfig = {
  defaultLanguage: "en" | "mr" | "hi";
  includeUpiQrLink: boolean;
  autoQueueCronReminders: boolean;
  minOverdueDays: number;
};

export function parseRecoveryConfig(raw: Record<string, unknown> | undefined): RecoveryConfig {
  return recoveryConfigSchema.parse(raw ?? {}) as RecoveryConfig;
}

export function buildMultilingualReminder(params: {
  language: "en" | "mr" | "hi";
  businessName: string;
  partyName: string;
  refNumber: string;
  amountDue: string;
  daysOverdue: number;
  upiLink: string | null;
}): string {
  const payLine = params.upiLink ? `\nUPI Pay: ${params.upiLink}` : "";
  if (params.language === "mr") {
    return `नमस्कार ${params.partyName}, ${params.businessName} कडून नम्र स्मरणपत्र: आपले बिल ${params.refNumber} साठी ₹${params.amountDue} थकीत आहे (${params.daysOverdue} दिवस उशीर). कृपया लवकरात लवकर पेमेंट करावे.${payLine}`;
  }
  if (params.language === "hi") {
    return `नमस्ते ${params.partyName}, ${params.businessName} से विनम्र अनुस्मारक: आपका बिल ${params.refNumber} की राशि ₹${params.amountDue} बकाया है (${params.daysOverdue} दिन लंबित)। कृपया शीघ्र भुगतान करें।${payLine}`;
  }
  return `Hello ${params.partyName}, friendly reminder from ${params.businessName}: Rs. ${params.amountDue} is pending for ${params.refNumber} (${params.daysOverdue} days overdue). Kindly settle at your earliest convenience.${payLine}`;
}

export function classifyAgingBucket(daysOverdue: number): "DUE_SOON" | "0_7" | "8_15" | "16_30" | "30_PLUS" {
  if (daysOverdue <= 0) return "DUE_SOON";
  if (daysOverdue <= 7) return "0_7";
  if (daysOverdue <= 15) return "8_15";
  if (daysOverdue <= 30) return "16_30";
  return "30_PLUS";
}
