import type { GameContent, GameState, TrainingRun } from '../contracts/types';
import { inheritedModelRights } from '../modules/model-runtime';
import { hasTeacherSkillEvaluation, isCoreSkill, teacherSkillScore, teacherStartOverhead, teacherStartWork } from '../modules/studio-teacher';
import { canonicalEqual } from './canonical';
import { checkedInteger } from './math';

const check = (condition: unknown, message: string): void => { if (!condition) throw new Error(message); };

/** Check the frozen terms and the boundary at which the run paid for teacher inference. */
export function assertStudioTeacher(state: GameState, run: TrainingRun, content: GameContent): void {
  const plan = run.plan!, stage = plan.modelDesign!.studio.stages.find(item => item.kind === 'compress');
  const teacher = plan.teacher;
  if (!teacher) {
    check(!stage?.teacherModelId && run.teacherWorkCompleted === undefined && run.teacherPhysicalWork === undefined, 'Custom training teacher work does not match its saved design.');
    return;
  }
  check(stage?.teacherModelId === teacher.modelId && stage.focus === teacher.domain, 'Custom training changed its selected teacher or skill.');
  const model = state.slices.models.versions[teacher.modelId];
  check(model && model.companyId === run.companyId && model.trainingRunId !== run.id && hasTeacherSkillEvaluation(state, model, teacher.domain, run.startedWeek),
    'Custom training needs its own teacher with a held-out test of the saved skill.');
  const rights = inheritedModelRights(state, teacher.modelId, content);
  const anchor = isCoreSkill(teacher.domain) ? run.anchorScores[teacher.domain] : plan.advanced!.anchors[teacher.domain];
  const target = isCoreSkill(teacher.domain) ? plan.targets[teacher.domain] : plan.advanced!.targets[teacher.domain];
  check(rights.weights && canonicalEqual(rights, teacher.rights) && teacher.scoreBps === teacherSkillScore(model, teacher.domain) && teacher.studentAnchorBps === anchor,
    'Custom training changed its teacher score, student anchor or license rights.');
  check(stage!.targetDeltaBps[teacher.domain] <= 0 || target <= teacher.scoreBps, 'The compression stage transferred a score above the selected teacher’s skill.');
  checkedInteger(teacher.requiredWork);
  check(teacher.requiredWork > 0 && teacher.residentMU === model.residentMU, 'Custom training changed the teacher’s frozen workload or memory.');
  const done = run.teacherWorkCompleted!, physical = run.teacherPhysicalWork!;
  checkedInteger(done); checkedInteger(physical);
  check(done <= teacher.requiredWork && (done > 0) === (physical > 0), 'Custom training teacher work exceeds its frozen requirement or lacks physical inference.');
  const start = teacherStartWork(run), overhead = run.checkpointOverheadCompleted ?? 0, checkpointCost = teacherStartOverhead(run);
  if (done > 0) check(run.preparationCompleted === plan.preparationRequired && run.completedWork >= start && overhead >= checkpointCost, 'Teacher generation preceded the previous stage.');
  if (done < teacher.requiredWork) check(run.completedWork <= start && overhead <= checkpointCost && run.status !== 'complete', 'Compression began before teacher generation was complete.');
}
