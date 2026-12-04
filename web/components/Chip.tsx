import { PHASE_LABEL } from "@/lib/format";
import type { Phase } from "@/lib/types";

export default function Chip({ phase }: { phase: Phase }) {
  return <span className="chip" data-p={phase}>{PHASE_LABEL[phase]}</span>;
}
