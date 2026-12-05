/** Shared Realtime channel naming for the teacher and student's active attempt. */
export const examAttemptChannelName = (attemptId: string) => `student-attempt-${attemptId}`;

export const examPresenceChannelName = (studentId: string, testId: string) => `skyview-exam-presence:${studentId}:${testId}`;

export const checkForOtherExamTab = (studentId: string, testId: string) => new Promise<boolean>((resolve) => {
  if (typeof BroadcastChannel === "undefined") { resolve(false); return; }
  const channel = new BroadcastChannel(examPresenceChannelName(studentId, testId));
  const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  let found = false;
  const timer = window.setTimeout(() => { channel.close(); resolve(found); }, 300);
  channel.onmessage = ({ data }) => {
    if (data?.type === "active" && data?.requestId === requestId) {
      found = true;
      window.clearTimeout(timer);
      channel.close();
      resolve(true);
    }
  };
  channel.postMessage({ type: "probe", requestId });
});
