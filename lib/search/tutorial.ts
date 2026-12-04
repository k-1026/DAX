export type TutorialStep = "hidden" | "category" | "recommend" | "waiting" | "results";
type Action = {type:"start"|"later"|"complete"} | {type:"selected"|"apply";valid:boolean} | {type:"finished";success:boolean};
export function tutorialStep(step: TutorialStep, action: Action): TutorialStep {
  if (action.type === "start") return "category";
  if (action.type === "later") return "hidden";
  if (action.type === "complete") return step === "results" ? "hidden" : step;
  if (step === "hidden") return step;
  if (action.type === "selected" && (step === "category" || step === "recommend")) return action.valid ? "recommend" : "category";
  if (action.type === "apply" && (step === "category" || step === "recommend")) return action.valid ? "waiting" : "category";
  if (action.type === "finished" && step === "waiting") return action.success ? "results" : "recommend";
  return step;
}
