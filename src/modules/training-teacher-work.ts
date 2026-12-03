import type { TrainingRun } from '../contracts/types';
import { mulDiv } from '../core/math';

/** Useful training work before teacher generation. Guided distillation starts at zero. */
export function teacherStartWork(run: TrainingRun): number {
  return run.plan?.modelDesign?.studio.stages.find(stage => stage.kind === 'compress')?.startWork ?? 0;
}

/** Checkpoint overhead is paid before generating examples if the checkpoint ends the preceding stage. */
export function teacherStartOverhead(run: TrainingRun): number {
  const start = teacherStartWork(run);
  return run.plan?.checkpoints.reduce((total, point) => mulDiv(run.requiredWork, point.atBps, 10000, 'ceil') <= start ? total + point.overheadWork : total, 0) ?? 0;
}

function teacherWorkRemaining(run: TrainingRun): number {
  return (run.plan?.teacher?.requiredWork ?? 0) - (run.teacherWorkCompleted ?? 0);
}

/** Total allowed development work while the teacher still owes serving work. */
export function trainingWorkBeforeTeacher(run: TrainingRun): number | null {
  if (teacherWorkRemaining(run) <= 0) return null;
  return Math.max(0, teacherStartWork(run) - run.completedWork) + Math.max(0, teacherStartOverhead(run) - (run.checkpointOverheadCompleted ?? 0));
}

export function teacherWorkPending(run: TrainingRun): number {
  return trainingWorkBeforeTeacher(run) === 0 ? teacherWorkRemaining(run) : 0;
}

/** Only a checkpoint that used its teacher's examples inherits the teacher's lineage and rights. */
export function trainingTeacherForModel(run: TrainingRun | undefined, modelId: string) {
  const teacher = run?.plan?.teacher;
  if (!run || !teacher) return undefined;
  if (!run.plan?.modelDesign || modelId === run.outputModelId) return teacher;
  const start = teacherStartWork(run);
  return run.plan.checkpoints.some(point => point.atBps < 10000
    && modelId === 'checkpoint-' + run.id + (point.atBps === 5000 ? '' : '-' + point.atBps)
    && mulDiv(run.requiredWork, point.atBps, 10000, 'ceil') > start) ? teacher : undefined;
}
