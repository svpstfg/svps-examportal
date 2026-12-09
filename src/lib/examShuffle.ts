/** Stable seeded shuffle so a student's layout survives refreshes and devices. */
const seededRandom = (seed: string) => {
  let state = 2166136261;
  for (let index = 0; index < seed.length; index++) {
    state ^= seed.charCodeAt(index);
    state = Math.imul(state, 16777619);
  }
  return () => {
    state += 0x6D2B79F5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
};

export const deterministicOrder = (length: number, seed: string, shuffle: boolean) => {
  const order = Array.from({ length }, (_, index) => index);
  if (!shuffle) return order;
  const random = seededRandom(seed);
  for (let index = order.length - 1; index > 0; index--) {
    const swap = Math.floor(random() * (index + 1));
    [order[index], order[swap]] = [order[swap], order[index]];
  }
  return order;
};

export const mapDisplayedAnswersToOriginal = (
  displayedAnswers: number[],
  questionOrder: number[],
  optionOrder: number[][],
) => {
  const answers = Array.from({ length: questionOrder.length }, () => -1);
  questionOrder.forEach((originalQuestionIndex, displayQuestionIndex) => {
    const displayedOptionIndex = displayedAnswers[displayQuestionIndex] ?? -1;
    answers[originalQuestionIndex] = displayedOptionIndex < 0
      ? -1
      : (optionOrder[displayQuestionIndex]?.[displayedOptionIndex] ?? displayedOptionIndex);
  });
  return answers;
};

export const mapDisplayedValuesToOriginal = <T,>(values: T[], questionOrder: number[]) => {
  const original = Array.from({ length: questionOrder.length }, () => undefined as T);
  questionOrder.forEach((originalIndex, displayIndex) => { original[originalIndex] = values[displayIndex]; });
  return original;
};

export const mapOriginalAnswersToDisplayed = (
  answers: number[],
  questionOrder: number[],
  optionOrder: number[][],
) => questionOrder.map((originalQuestionIndex, displayQuestionIndex) => {
  const originalOptionIndex = answers[originalQuestionIndex] ?? -1;
  return originalOptionIndex < 0 ? -1 : (optionOrder[displayQuestionIndex]?.indexOf(originalOptionIndex) ?? -1);
});
