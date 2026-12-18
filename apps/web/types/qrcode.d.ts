declare module "qrcode" { export function toString(text: string, opts?: { type?: "svg"; margin?: number; errorCorrectionLevel?: "L" | "M" | "Q" | "H" }): Promise<string> }
