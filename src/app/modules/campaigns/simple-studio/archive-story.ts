// Historic story blocks are plain text. Clean the presentation without changing the stored revision.
const paymentInstruction = /(?:תרמו|תירמו|לתשלום|לתרומה|לתרומות|רוצים לתרום|ניתן לתרום|אפשר לתרום|תרומה באמצעות|תרומה דרך|(?:באמצעות|דרך|אפליקציית|תשלום ב[־ -]?)\s*ביט|העברה בנקאית|(?:מספר |מס[׳\x27.]? )?(?:חשבון בנק|חשבון לתרומות|החשבון לתרומות)|מספר (?:החשבון|סניף)|bank transfer|donate (?:now|here|via)|payment link|cardcom)/iu;

export function archiveStoryParagraphs(value: string): string[] {
  return value
    .replace(/<(form|script|style|iframe|object|embed)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<\/?(?:p|div|br|li|h[1-6])\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>|\[\/?[\w-]+(?:[ =][^\]\n]*)?\]/g, '')
    .replace(/https?:\/\/\S+|www\.\S+/gi, '')
    .split(/\r?\n+/)
    .map(paragraph => paragraph.split(/(?<=[.!?])\s+/)
      .map(sentence => sentence.trim())
      .filter(sentence => sentence && !paymentInstruction.test(sentence))
      .join(' ')
      .replace(/(?:\+972[- ]?|0)(?:[2-9]\d?)[- ]?\d{3}[- ]?\d{4}\b/g, '')
      .replace(/[<>]/g, '')
      .trim())
    .filter(Boolean);
}
