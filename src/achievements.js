export const milestones = [
  [60, 'Mouse'], [300, 'Trinity'], [900, 'Tank'], [1800, 'Niobe'],
  [3600, 'Morpheus'], [18000, 'The Oracle'], [28800, 'Seraph'],
  [64800, 'Agent Smith'], [86400, 'The Architect'], [172800, 'Neo'],
];

export function earnedMilestones(seconds) {
  return milestones.findLastIndex(([threshold]) => seconds >= threshold) + 1;
}
