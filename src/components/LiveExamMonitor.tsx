import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Clock3, Radio, ShieldAlert, UserRound } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Class, Course, Chapter, Test, Question } from "@/types";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { examAttemptChannelName } from "@/lib/examRealtime";

type AttemptRow = {
  id: string;
  test_id: string;
  student_id: string;
  answers: number[];
  score: number;
  time_spent: number;
  remaining_seconds: number | null;
  current_question_index: number;
  exam_session_id: string | null;
  question_times: number[];
  tab_switch_count: number;
  fullscreen_exit_count: number;
  proctoring: any;
  status: string;
  created_at: string;
  completed_at: string;
  updated_at: string;
  last_seen_at: string;
  session_conflict_count: number;
  session_conflict_events: any;
  students: { name: string; email: string } | null;
};

interface Props {
  classes: Class[];
  courses: Course[];
  chapters: Chapter[];
  tests: Test[];
}

export const LiveExamMonitor = ({ classes, courses, chapters, tests }: Props) => {
  const [classId, setClassId] = useState("all");
  const [testId, setTestId] = useState("");
  const [attempts, setAttempts] = useState<AttemptRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [confirmAttempt, setConfirmAttempt] = useState<AttemptRow | null>(null);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [monitorError, setMonitorError] = useState<string | null>(null);
  const [warningSendingId, setWarningSendingId] = useState<string | null>(null);
  const lastLoadErrorToastRef = useRef("");
  const loadRequestIdRef = useRef(0);
  const [, setClock] = useState(0);

  const classIdForTest = useCallback((test: Test) => {
    const chapter = chapters.find((item) => item.id === test.chapterId);
    const course = courses.find((item) => item.id === chapter?.courseId);
    return course?.classId || "";
  }, [chapters, courses]);

  const visibleTests = useMemo(() => tests.filter((test) => classId === "all" || classIdForTest(test) === classId), [tests, classId, classIdForTest]);
  const selectedTest = tests.find((test) => test.id === testId);

  useEffect(() => {
    if (testId && visibleTests.some((test) => test.id === testId)) return;
    let cancelled = false;
    const chooseTest = async () => {
      const testIds = visibleTests.map((test) => test.id);
      if (!testIds.length) { setTestId(""); return; }
      const { data } = await supabase.from("test_attempts").select("test_id").in("test_id", testIds).eq("status", "in_progress").limit(1);
      if (!cancelled) setTestId(data?.[0]?.test_id || testIds[0]);
    };
    void chooseTest();
    return () => { cancelled = true; };
  }, [visibleTests, testId]);

  const loadAttempts = useCallback(async () => {
    if (!testId) { setAttempts([]); return; }
    const requestId = ++loadRequestIdRef.current;
    setLoading(true);
    const recentSince = new Date(Date.now() - 15 * 60_000).toISOString();
    const activeResult = await supabase.from("test_attempts")
      .select("id,test_id,student_id,answers,score,time_spent,remaining_seconds,current_question_index,exam_session_id,question_times,question_media_plays,tab_switch_count,fullscreen_exit_count,proctoring,status,created_at,completed_at,updated_at,last_seen_at,session_conflict_count,session_conflict_events,students(name,email)")
      .eq("test_id", testId).eq("status", "in_progress").order("last_seen_at", { ascending: false }).limit(250)
      .abortSignal(AbortSignal.timeout(12_000));
    if (requestId !== loadRequestIdRef.current) return;
    if (activeResult.error) {
      const failure = activeResult.error;
      const message = `${failure.code ? `${failure.code}: ` : ""}${failure.message}`;
      console.error("Live exam monitor load failed:", failure);
      setMonitorError(message);
      if (lastLoadErrorToastRef.current !== message) toast.error(`Live monitor could not load attempts: ${message}`);
      lastLoadErrorToastRef.current = message;
      setLoading(false);
      return;
    }
    setMonitorError(null);
    lastLoadErrorToastRef.current = "";
    const activeRows = (activeResult.data || []) as unknown as AttemptRow[];
    setAttempts((current) => [...activeRows, ...current.filter((row) => row.status === "completed")]
      .sort((a, b) => new Date(b.last_seen_at || b.updated_at || b.completed_at).getTime() - new Date(a.last_seen_at || a.updated_at || a.completed_at).getTime()));
    setLoading(false);

    // Active students are rendered as soon as their small query returns. Recent
    // submissions are supplementary and must not hold the live monitor spinner.
    const recentResult = await supabase.from("test_attempts")
      .select("id,test_id,student_id,answers,score,time_spent,remaining_seconds,current_question_index,exam_session_id,question_times,question_media_plays,tab_switch_count,fullscreen_exit_count,proctoring,status,created_at,completed_at,updated_at,last_seen_at,session_conflict_count,session_conflict_events,students(name,email)")
      .eq("test_id", testId).eq("status", "completed").gte("completed_at", recentSince)
      .order("completed_at", { ascending: false }).limit(100).abortSignal(AbortSignal.timeout(12_000));
    if (requestId !== loadRequestIdRef.current) return;
    if (recentResult.error) {
      console.warn("Could not load recent submissions:", recentResult.error);
      return;
    }
    const recentRows = (recentResult.data || []) as unknown as AttemptRow[];
    setAttempts((current) => {
      const active = current.filter((row) => row.status === "in_progress");
      const byId = new Map([...recentRows, ...current.filter((row) => row.status === "completed")].map((row) => [row.id, row]));
      return [...active, ...byId.values()].sort((a, b) => new Date(b.last_seen_at || b.updated_at || b.completed_at).getTime() - new Date(a.last_seen_at || a.updated_at || a.completed_at).getTime());
    });
  }, [testId]);

  useEffect(() => { void loadAttempts(); }, [loadAttempts]);

  useEffect(() => {
    if (!testId) return;
    const channel = supabase.channel("live-exam-monitor")
      .on("postgres_changes", { event: "*", schema: "public", table: "test_attempts", filter: `test_id=eq.${testId}` }, () => { void loadAttempts(); })
      .subscribe();
    const interval = window.setInterval(() => { void loadAttempts(); }, 15_000);
    return () => { window.clearInterval(interval); void supabase.removeChannel(channel); };
  }, [testId, loadAttempts]);

  useEffect(() => {
    const interval = window.setInterval(() => setClock((value) => value + 1), 5_000);
    return () => window.clearInterval(interval);
  }, []);

  const forceSubmit = async () => {
    const row = confirmAttempt;
    if (!row || !selectedTest) return;
    setProcessingId(row.id);
    const questions = selectedTest.questions as Question[];
    const answers = row.answers || [];
    const totalMarks = questions.length || 1;
    const rawMarks = answers.reduce((marks, answer, index) => {
      if (answer === questions[index]?.correctAnswer) return marks + 1;
      if (answer >= 0) return marks - (selectedTest.negativeMarking || 0);
      return marks;
    }, 0);
    const score = Math.round(Math.max(0, rawMarks) / totalMarks * 100);
    const { data, error } = await supabase.from("test_attempts").update({
      status: "completed",
      score,
      completed_at: new Date().toISOString(),
      remaining_seconds: 0,
      time_spent: Math.max(0, selectedTest.duration * 60 - (row.remaining_seconds || 0)),
    } as any).eq("id", row.id).eq("status", "in_progress").select("id").maybeSingle();
    if (error) toast.error("Could not force-submit this attempt. Check the monitor migration and teacher permissions.");
    else if (!data) toast.error("This attempt is no longer active. Refreshing the monitor.");
    else toast.success(`Submitted ${row.students?.name || "student"}'s exam.`);
    setProcessingId(null);
    if (!error && data) setConfirmAttempt(null);
    void loadAttempts();
  };

  const sendWarning = async (row: AttemptRow) => {
    const warning = {
      message: "Teacher Warning: Please stay in full-screen mode and keep your eyes on your test.",
      at: new Date().toISOString(),
    };
    setWarningSendingId(row.id);
    const { data, error } = await supabase.from("test_attempts").update({ teacher_warning: warning } as any)
      .eq("id", row.id).eq("status", "in_progress").select("id").maybeSingle();
    if (error || !data) {
      console.error("Could not save teacher warning:", error);
      toast.error(error
        ? `Warning could not be saved: ${error.code ? `${error.code}: ` : ""}${error.message}`
        : "Warning was not saved because this attempt is no longer active. Refresh the monitor.");
      setWarningSendingId(null);
      return;
    }

    const channel = supabase.channel(examAttemptChannelName(row.id));
    let deliveredLive = false;
    try {
      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error("Realtime channel timed out")), 8_000);
        channel.subscribe((status) => {
          if (status === "SUBSCRIBED") { window.clearTimeout(timeout); resolve(); }
          if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") { window.clearTimeout(timeout); reject(new Error(`Realtime channel ${status.toLowerCase()}`)); }
        });
      });
      const result = await channel.send({
        type: "broadcast",
        event: "teacher_warning",
        payload: warning,
      });
      if (result !== "ok") throw new Error("The live push failed; the saved warning will appear on the student's next sync.");
      deliveredLive = true;
    } catch (error) {
      console.error("Teacher warning broadcast failed:", error);
      toast.info("Warning saved. It will appear when the student's exam reconnects.");
    } finally {
      await supabase.removeChannel(channel);
    }
    if (deliveredLive) toast.success(`Warning shown to ${row.students?.name || "student"}.`);
    setWarningSendingId(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-2xl font-semibold"><Radio className="h-6 w-6 text-primary" /> Live Exam Monitor</h2>
          <p className="text-sm text-muted-foreground">Monitor active students, integrity events, and recent submissions.</p>
        </div>
        <Badge variant="outline" className="gap-2"><span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" /> LIVE</Badge>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Select value={classId} onValueChange={setClassId}>
          <SelectTrigger><SelectValue placeholder="Select class" /></SelectTrigger>
          <SelectContent><SelectItem value="all">All classes</SelectItem>{classes.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={testId} onValueChange={setTestId}>
          <SelectTrigger><SelectValue placeholder="Select test" /></SelectTrigger>
          <SelectContent>{visibleTests.map((item) => <SelectItem key={item.id} value={item.id}>{item.title}</SelectItem>)}</SelectContent>
        </Select>
      </div>

      {monitorError && <Card className="border-destructive/50"><CardContent className="py-3 text-sm text-destructive">Monitor data could not be refreshed: {monitorError}</CardContent></Card>}
      {!testId ? <Card><CardContent className="py-10 text-center text-muted-foreground">Create a test to use the live monitor.</CardContent></Card> : loading && attempts.length === 0 ? <Card><CardContent className="py-10 text-center text-muted-foreground">Loading attempts…</CardContent></Card> : attempts.length === 0 ? <Card><CardHeader><CardTitle className="text-base">No recent attempts</CardTitle><CardDescription>Active exams and submissions from the last 15 minutes will appear here.</CardDescription></CardHeader></Card> : (
        <div className="grid gap-4 xl:grid-cols-2">
          {attempts.map((row) => {
            const questionTotal = selectedTest?.questions.length || 0;
            const answered = (row.answers || []).filter((answer) => answer >= 0).length;
            const progress = questionTotal ? Math.round(answered / questionTotal * 100) : 0;
            const staleSeconds = (Date.now() - new Date(row.last_seen_at || row.updated_at || row.completed_at).getTime()) / 1000;
            const connection = row.status === "completed" ? "Submitted" : staleSeconds <= 25 ? "Active" : staleSeconds <= 60 ? "Idle / Offline" : "Offline";
            const violations = (row.tab_switch_count || 0) + (row.fullscreen_exit_count || 0);
            const studentName = row.students?.name || row.students?.email || `Student ${row.student_id.slice(0, 8)}`;
            const events = Array.isArray(row.proctoring?.events) ? row.proctoring.events as { type: string; at: string }[] : [];
            const tabSwitches = Math.max(row.tab_switch_count || 0, events.filter((event) => event.type === "tab_switch").length);
            const fullscreenExits = Math.max(row.fullscreen_exit_count || 0, events.filter((event) => event.type === "fullscreen_exit").length);
            return (
              <Card key={row.id} className={(row.session_conflict_count || 0) > 0 ? "border-destructive/60 bg-destructive/[0.035]" : violations ? "border-amber-500/50 bg-amber-500/[0.035]" : ""}>
                <CardHeader className="space-y-3 pb-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-center gap-2"><UserRound className="h-4 w-4 text-muted-foreground" /><div><CardTitle className="text-base">{studentName}</CardTitle><CardDescription>{row.students?.email || `ID ${row.student_id.slice(0, 8)}`}</CardDescription></div></div>
                    <Badge variant={connection === "Active" ? "default" : connection === "Submitted" ? "secondary" : "outline"} className={connection === "Active" ? "bg-emerald-600 hover:bg-emerald-600" : connection === "Offline" ? "border-destructive text-destructive" : connection === "Idle / Offline" ? "border-amber-500 text-amber-700" : ""}>{connection}</Badge>
                  </div>
                  <div className="space-y-2"><div className="flex justify-between text-sm"><span>Answered {answered} / {questionTotal}</span><span>Q{Math.min((row.current_question_index || 0) + 1, questionTotal)} / {questionTotal}</span></div><Progress value={progress} /></div>
                  <div className="flex flex-wrap gap-2 text-sm text-muted-foreground"><span className="inline-flex items-center gap-1"><Clock3 className="h-4 w-4" />{row.status === "completed" ? "Submitted" : `${Math.floor((row.remaining_seconds || 0) / 60)}:${String((row.remaining_seconds || 0) % 60).padStart(2, "0")} left`}</span><span>Updated {Math.max(0, Math.floor(staleSeconds))}s ago</span></div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex flex-wrap gap-2"><Badge variant={tabSwitches ? "destructive" : "outline"} className="gap-1"><ShieldAlert className="h-3 w-3" />Tab Switches: {tabSwitches}</Badge><Badge variant={fullscreenExits ? "destructive" : "outline"} className="gap-1"><AlertTriangle className="h-3 w-3" />Full-Screen Exits: {fullscreenExits}</Badge></div>
                  {(row.session_conflict_count || 0) > 0 && <Badge variant="destructive">Blocked additional logins: {row.session_conflict_count}</Badge>}
                  {events.length > 0 && <details className="rounded-md border px-3 py-2 text-sm"><summary className="cursor-pointer font-medium">Recent integrity events ({events.length})</summary><ul className="mt-2 space-y-1 text-xs text-muted-foreground">{events.slice(-12).reverse().map((event, index) => <li key={`${event.at}-${index}`}>{event.type.replace(/_/g, " ")} · {new Date(event.at).toLocaleString()}</li>)}</ul></details>}
                  {row.status === "in_progress" && <div className="flex flex-wrap gap-2 border-t pt-3"><Button size="sm" variant="outline" onClick={() => void sendWarning(row)} disabled={warningSendingId === row.id}>{warningSendingId === row.id ? "Sending…" : "Send Warning"}</Button><Button size="sm" variant="destructive" onClick={() => setConfirmAttempt(row)} disabled={processingId === row.id}>Force Submit</Button></div>}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <AlertDialog open={!!confirmAttempt} onOpenChange={(open) => !open && setConfirmAttempt(null)}>
        <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Force-submit this exam?</AlertDialogTitle><AlertDialogDescription>This will finalize {confirmAttempt?.students?.name || "this student's"} current answers, calculate the score, and close the attempt.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={(event) => { event.preventDefault(); void forceSubmit(); }}>Force Submit</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
