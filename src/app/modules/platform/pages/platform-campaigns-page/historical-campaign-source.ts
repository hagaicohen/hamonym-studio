const israelsSourceIds = new Set([
  '25','293','1018','2756','2838','4161','4557','5073','5671','5837','5873','5954',
]);

export function historicalSourceOrganizer(id: string): string | undefined {
  return israelsSourceIds.has(id) ? 'ישראלס' : undefined;
}
