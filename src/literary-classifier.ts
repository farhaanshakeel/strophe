import { LiteraryTag } from "./database";

const WRITER_PATTERN =
  /\b(?:i['’]?m|i am)\s+(?:a\s+)?writer\b|\b(?:writer|writers)\s+(?:and|\/)\s+(?:poet|poets)\b|\bi\s+(?:read\s+and\s+)?write\b(?=[^.!?]*(?:short stories|novels?|fiction|plays|scripts|essays))|\bmy\s+(?:short stories|novels|fiction|plays|scripts|essays)\b/i;
const POET_PATTERN =
  /\b(?:i['’]?m|i am)\s+(?:a\s+)?poet\b|\b(?:writer|writers)\s+(?:and|\/)\s+(?:a\s+)?(?:poet|poets)\b|\b(?:poet|poets)\s+(?:and|\/)\s+(?:writer|writers)\b|\bi\s+write\b(?=[^.!?]*(?:poetry|poems?|verse))|\bmy\s+poetry\b/i;

export function classifyIntroduction(introduction: string): LiteraryTag {
  const isWriter = WRITER_PATTERN.test(introduction);
  const isPoet = POET_PATTERN.test(introduction);

  if (isWriter && isPoet) {
    return "BOTH";
  }
  if (isWriter) {
    return "WRITER";
  }
  if (isPoet) {
    return "POET";
  }
  return "UNCLASSIFIED";
}
