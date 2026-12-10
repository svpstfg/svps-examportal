import { useState, useEffect, useRef } from "react";
import html2canvas from "html2canvas";
import jsPDF from "jspdf";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { Clock, BookOpen, Play, CheckCircle, AlertCircle, Trophy, Target, GraduationCap, User, LogOut, Calendar, FileText, Lock, Crown, Download, Sparkles, Flag, Loader2, Printer } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { format } from "date-fns";
import { Class, Course, Chapter, Question, Test, TestAttempt, Student } from "@/types";
import { supabase } from "@/integrations/supabase/client";
import { RichTextDisplay } from "./RichTextDisplay";
import { QuestionMediaPlayer } from "./QuestionMediaPlayer";
import { isAnswered, isAnswerCorrect, normalizeQuestionTime, getQuestionRemark } from "@/lib/answers";
import { AnswerSheetView } from "./AnswerSheetView";
import { useAuth } from "@/hooks/useAuth";
import { JoinClassCard } from "./JoinClassCard";
import { useNavigate } from "react-router-dom";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarFooter,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  useSidebar,
} from "@/components/ui/sidebar";
import { PanelLeftClose, PanelLeftOpen, Bell, History, RefreshCw, MessageCircle } from "lucide-react";


import { QuestionPaperDownload } from "./QuestionPaperDownload";
import { StudentDoubtChat } from "./StudentDoubtChat";
import { ClassLeaderboard } from "./ClassLeaderboard";
import { TestResults } from "./TestResults";
import { UpgradeBanner } from "./UpgradeBanner";
import { ReexamRequestButton } from "./ReexamRequestButton";
import { LearningPlan } from "./LearningPlan";
import { formatDateOnly, parseDateOnly } from "@/lib/scheduledDate";
import { deterministicOrder, mapDisplayedAnswersToOriginal, mapDisplayedValuesToOriginal, mapOriginalAnswersToDisplayed } from "@/lib/examShuffle";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { checkForOtherExamTab, examAttemptChannelName, examPresenceChannelName } from "@/lib/examRealtime";

const RESUME_KEY = (studentId: string, testId: string) => `test_progress_${studentId}_${testId}`;
const EXAM_SESSION_KEY = (studentId: string, testId: string) => `exam_session_${studentId}_${testId}`;
const leaveExamFullscreen = () => {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
};

const CollapseToggle = ({ className }: { className?: string }) => {
  const { state, toggleSidebar, isMobile, openMobile } = useSidebar();
  const expanded = isMobile ? openMobile : state === "expanded";
  return (
    <Button
      variant="ghost"
      size="icon"
      className={className}
      onClick={toggleSidebar}
      aria-label={expanded ? "Collapse sidebar" : "Expand sidebar"}
    >
      {expanded ? <PanelLeftClose className="h-5 w-5" /> : <PanelLeftOpen className="h-5 w-5" />}
    </Button>
  );
};

export const StudentDashboard = () => {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [student, setStudent] = useState<Student | null>(null);
  const [classes, setClasses] = useState<Class[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [tests, setTests] = useState<Test[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingProgress, setLoadingProgress] = useState(5);
  const [contentLoadError, setContentLoadError] = useState(false);
  const [dataRevision, setDataRevision] = useState(0);
  const [attempts, setAttempts] = useState<TestAttempt[]>([]);
  const [aiReportsByTeacher, setAiReportsByTeacher] = useState<Record<string, boolean>>({});
  const [portalTitlesByTeacher, setPortalTitlesByTeacher] = useState<Record<string, string>>({});
  const [testTabsByTeacher, setTestTabsByTeacher] = useState<Record<string, { newTests: boolean; proTests: boolean; scheduledTests: boolean; completedTests: boolean }>>({});
  const [reexamGrants, setReexamGrants] = useState<string[]>([]);
  const [enrolledClassIds, setEnrolledClassIds] = useState<string[]>([]);
  const [studentTiers, setStudentTiers] = useState<Record<string, 'free' | 'pro'>>({});
  const [subscriptionExpiry, setSubscriptionExpiry] = useState<Record<string, Date | null>>({});
  const [allStudentIds, setAllStudentIds] = useState<string[]>([]);
  const [studentIdByClass, setStudentIdByClass] = useState<Record<string, string>>({});
  const [selectedClassId, setSelectedClassId] = useState<string>('all');
  const [currentTest, setCurrentTest] = useState<Test | null>(null);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [selectedAnswers, setSelectedAnswers] = useState<number[]>([]);
  const [markedQuestions, setMarkedQuestions] = useState<number[]>([]);
  const [questionOrder, setQuestionOrder] = useState<number[]>([]);
  const [optionOrder, setOptionOrder] = useState<number[][]>([]);
  const [omrMode, setOmrMode] = useState(false);
  const [proctorWarning, setProctorWarning] = useState<{ type: string; count: number } | null>(null);
  const [teacherWarningMessage, setTeacherWarningMessage] = useState<{ message: string; at: string } | null>(null);
  const [mediaPlayCounts, setMediaPlayCounts] = useState<Record<string, number[]>>({});
  const mediaPlayCountsRef = useRef<Record<string, number[]>>({});
  const mediaPlayCountsDisplayRef = useRef<Record<string, number[][]>>({});
  const mediaFrameFocusGraceUntilRef = useRef(0);
  const lastTeacherWarningAtRef = useRef<string | null>(null);
  const [proctorCounts, setProctorCounts] = useState({ tab: 0, fullscreen: 0 });
  const [proctorEvents, setProctorEvents] = useState<{ type: string; at: string }[]>([]);
  const proctorCountsRef = useRef({ tab: 0, fullscreen: 0 });
  const proctorEventsRef = useRef<{ type: string; at: string }[]>([]);
  const questionOrderRef = useRef<number[]>([]);
  const optionOrderRef = useRef<number[][]>([]);
  const currentAttemptIdRef = useRef<string | null>(null);
  const lastFocusViolationRef = useRef(0);
  const [timeLeft, setTimeLeft] = useState(0);
  const [isTestActive, setIsTestActive] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [activeAttemptId, setActiveAttemptId] = useState<string | null>(null);
  const currentQuestionIndexRef = useRef(0);
  const activeSessionIdRef = useRef<string | null>(null);
  const [currentAttempt, setCurrentAttempt] = useState<TestAttempt | null>(null);
  const [showAllTestHistory, setShowAllTestHistory] = useState(false);
  const [viewingAnswerSheet, setViewingAnswerSheet] = useState<{ attempt: TestAttempt; test: Test } | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  // Per-question time tracking (seconds spent on each question)
  const questionTimesRef = useRef<number[]>([]);
  const questionStartRef = useRef<number>(Date.now());
  // Refs used to persist an "unfinished" record if the student leaves mid-test
  const isTestActiveRef = useRef(false);
  const submittedRef = useRef(false);
  const submittingRef = useRef(false);
  const abandonSavedRef = useRef(false);
  const selectedAnswersRef = useRef<number[]>([]);
  const timeLeftRef = useRef(0);
  const currentTestRef = useRef<Test | null>(null);
  const studentRef = useRef<Student | null>(null);
  const progressSyncInFlightRef = useRef(false);
  const progressSyncPendingRef = useRef(false);
  const lastProgressSyncErrorAtRef = useRef(0);

  const syncAttemptProgress = async () => {
    const activeTest = currentTestRef.current;
    const activeStudent = studentRef.current;
    const attemptId = currentAttemptIdRef.current;
    const sessionId = activeSessionIdRef.current;
    if (!activeTest || !activeStudent || !attemptId || !sessionId) return;
    if (progressSyncInFlightRef.current) { progressSyncPendingRef.current = true; return; }
    progressSyncInFlightRef.current = true;
    try {
      const originalAnswers = mapDisplayedAnswersToOriginal(selectedAnswersRef.current, questionOrderRef.current, optionOrderRef.current);
      const { data, error } = await supabase.from('test_attempts').update({
        answers: originalAnswers,
        remaining_seconds: timeLeftRef.current,
        last_seen_at: new Date().toISOString(),
        time_spent: Math.max(0, activeTest.duration * 60 - timeLeftRef.current),
        question_times: mapDisplayedValuesToOriginal(questionTimesRef.current.slice(0, activeTest.questions.length).map(normalizeQuestionTime), questionOrderRef.current),
        current_question_index: currentQuestionIndexRef.current,
        question_order: questionOrderRef.current,
        option_order: optionOrderRef.current,
        tab_switch_count: proctorCountsRef.current.tab,
        fullscreen_exit_count: proctorCountsRef.current.fullscreen,
        proctoring: { tab_switches: proctorCountsRef.current.tab, fullscreen_exits: proctorCountsRef.current.fullscreen, events: proctorEventsRef.current, media_play_counts: mediaPlayCountsRef.current },
        exam_session_id: sessionId,
        question_media_plays: mediaPlayCountsDisplayRef.current,
      } as any).eq('id', attemptId).eq('status', 'in_progress').eq('exam_session_id', sessionId).select('id').maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('The active attempt was not updated. It may have been submitted or replaced in another session.');
    } catch (error) {
      console.warn('Progress sync failed; local recovery is available.', error);
      const now = Date.now();
      if (now - lastProgressSyncErrorAtRef.current > 30_000) {
        lastProgressSyncErrorAtRef.current = now;
        toast.error(`Could not sync exam progress. Your local answers are saved. ${error instanceof Error ? error.message : ''}`);
      }
    } finally {
      progressSyncInFlightRef.current = false;
      if (progressSyncPendingRef.current) {
        progressSyncPendingRef.current = false;
        void syncAttemptProgress();
      }
    }
  };

  const handleDownloadResultPdf = async () => {
    const node = resultRef.current;
    if (!node || !currentTest) return;
    setDownloadingPdf(true);
    try {
      await document.fonts.ready;
      await new Promise((r) => setTimeout(r, 100));
      const canvas = await html2canvas(node, {
        scale: 2,
        useCORS: true,
        backgroundColor: "#ffffff",
        logging: false,
        allowTaint: true,
        windowWidth: node.scrollWidth,
      });
      const imgData = canvas.toDataURL("image/png");
      const pdf = new jsPDF("p", "mm", "a4");
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = pdf.internal.pageSize.getHeight();
      const ratio = pdfWidth / canvas.width;
      const totalPdfHeight = canvas.height * ratio;
      let position = 0;
      let remaining = totalPdfHeight;
      while (remaining > 0) {
        if (position > 0) pdf.addPage();
        pdf.addImage(imgData, "PNG", 0, -position, pdfWidth, totalPdfHeight);
        position += pdfHeight;
        remaining -= pdfHeight;
      }
      pdf.save(`${currentTest.title.replace(/\s+/g, "_")}_Result.pdf`);
    } catch (err) {
      console.error("PDF download error:", err);
      toast.error("Failed to generate PDF");
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handlePrintResult = () => {
    if (!resultRef.current) return;
    window.print();
  };


  // Load data from Supabase
  useEffect(() => {
    const loadData = async () => {
      setLoadingProgress(5);
      setContentLoadError(false);
      if (!user) {
        setLoading(false);
        return;
      }
      
      try {
        console.log('Loading student data for email:', user.email);
        
        // Get student profile (may have multiple rows for multi-class enrollment)
        const { data: studentRows, error: studentError } = await supabase
          .from('students')
          .select('*')
          .eq('email', user.email);

        console.log('Student query result:', { studentRows, studentError });

        if (studentError) {
          console.error('Error fetching student:', studentError);
          toast.error('Error loading student profile. Please try again.');
          setLoading(false);
          return;
        }

        const studentData = studentRows && studentRows.length > 0 ? studentRows[0] : null;
        setLoadingProgress(15);

        // If no student profile, check if user is a teacher
        if (!studentData) {
          console.log('No student profile found, checking teacher profile');
          
          const { data: profileData } = await supabase
            .from('profiles')
            .select('*')
            .eq('user_id', user.id)
            .maybeSingle();
          
          // Load all data for teacher viewing as student
          const [classesRes, coursesRes, chaptersRes, testsRes] = await Promise.all([
            supabase.from('classes').select('*').order('created_at', { ascending: false }),
            supabase.from('courses').select('*').order('created_at', { ascending: false }),
            supabase.from('chapters').select('*').order('created_at', { ascending: false }),
            supabase.from('tests').select('*').order('created_at', { ascending: false })
          ]);

          if (classesRes.error || coursesRes.error || chaptersRes.error || testsRes.error) {
            console.error('Error fetching data for teacher');
            toast.error('Error loading dashboard data');
            setLoading(false);
            return;
          }

          // Transform data for teacher
          const transformedClasses: Class[] = classesRes.data?.map(c => ({
            id: c.id,
            name: c.name,
            description: c.description || '',
            teacherId: c.teacher_id,
            createdAt: new Date(c.created_at),
            studentCount: c.student_count || 0,
            inviteCode: (c as any).invite_code || ''
          })) || [];

          const transformedCourses: Course[] = coursesRes.data?.map(c => ({
            id: c.id,
            name: c.name,
            description: c.description || '',
            classId: c.class_id,
            chapterCount: c.chapter_count || 0,
            createdAt: new Date(c.created_at)
          })) || [];

          const transformedChapters: Chapter[] = chaptersRes.data?.map(c => ({
            id: c.id,
            name: c.name,
            description: c.description || '',
            courseId: c.course_id,
            testCount: c.test_count || 0
          })) || [];

          const transformedTests: Test[] = testsRes.data?.map(t => ({
            id: t.id,
            title: t.title,
            duration: t.duration,
            chapterId: t.chapter_id,
            questions: (t.questions as any as Question[]) || [],
            createdAt: new Date(t.created_at),
            scheduledDate: parseDateOnly(t.scheduled_date),
            scheduledTime: t.scheduled_time || undefined,
            isScheduled: t.is_scheduled || false,
            isPro: (t as any).is_pro || false,
            isVisible: (t as any).is_visible ?? true,
            closeAfterSchedule: (t as any).close_after_schedule || false,
            singleAttempt: (t as any).single_attempt || false,
            negativeMarking: Number((t as any).negative_marking) || 0,
            shuffleQuestions: Boolean((t as any).shuffle_questions),
            shuffleOptions: Boolean((t as any).shuffle_options),
            enableProctoring: Boolean((t as any).enable_proctoring),
            proctoringWarningLimit: Number((t as any).proctoring_warning_limit) || 3,
            proctoringAutoSubmit: (t as any).proctoring_auto_submit ?? true,
          })) || [];

          setClasses(transformedClasses);
          setCourses(transformedCourses);
          setChapters(transformedChapters);
          setTests(transformedTests);
          setAttempts([]);
          setLoading(false);
          return;
        }

        const transformedStudent: Student = {
          id: studentData.id,
          name: studentData.name,
          email: studentData.email,
          classId: studentData.class_id,
          enrolledAt: new Date(studentData.enrolled_at)
        };
        setStudent(transformedStudent);
        const studentIds = studentRows.map((item) => item.id);
        const completeLoadStep = () => setLoadingProgress((progress) => Math.min(92, progress + 13));

        // Fetch only the fields this screen needs. All requests start together.
        const sharedPromise = Promise.all([
          supabase.from('classes').select('id, name, description, teacher_id, created_at, student_count, invite_code').order('created_at', { ascending: false }).then((result) => { completeLoadStep(); return result; }),
          supabase.from('courses').select('id, name, description, class_id, chapter_count, created_at').order('created_at', { ascending: false }).then((result) => { completeLoadStep(); return result; }),
          supabase.from('chapters').select('id, name, description, course_id, test_count').order('created_at', { ascending: false }).then((result) => { completeLoadStep(); return result; }),
          supabase.from('tests').select('id, title, duration, chapter_id, questions, created_at, scheduled_date, scheduled_time, is_scheduled, is_pro, is_visible, close_after_schedule, single_attempt, negative_marking, shuffle_questions, shuffle_options, enable_proctoring, proctoring_warning_limit').order('created_at', { ascending: false }).then((result) => { completeLoadStep(); return result; }),
        ]);
        const attemptsPromise = supabase
          .from('test_attempts')
          .select('id, test_id, student_id, answers, score, completed_at, time_spent, question_times, question_media_plays, status, remaining_seconds, current_question_index, last_seen_at, updated_at, created_at')
          .in('student_id', studentIds)
          .in('status', ['completed', 'in_progress'])
          .order('updated_at', { ascending: false })
          .then((result) => { completeLoadStep(); return result; });
        const enrollmentsPromise = supabase
          .from('student_enrollments')
          .select('student_id, class_id, tier, subscription_expires_at')
          .in('student_id', studentIds)
          .then((result) => { completeLoadStep(); return result; });

        const [classesRes, coursesRes, chaptersRes, testsRes] = await sharedPromise;
        const attemptsRes = await attemptsPromise;
        const enrollmentsRes = await enrollmentsPromise;

        // Read in-progress attempts directly so a server-only resume can never
        // be hidden by missing or expired browser localStorage.
        const liveAttemptsRes = await supabase
          .from('test_attempts')
          .select('id, test_id, student_id, answers, score, completed_at, time_spent, question_times, question_media_plays, status, remaining_seconds, current_question_index, last_seen_at, updated_at, created_at')
          .in('student_id', studentIds)
          .eq('status', 'in_progress')
          .order('updated_at', { ascending: false });

        if (classesRes.error) console.error('Classes error:', classesRes.error);
        if (coursesRes.error) console.error('Courses error:', coursesRes.error);
        if (chaptersRes.error) console.error('Chapters error:', chaptersRes.error);
        if (testsRes.error) console.error('Tests error:', testsRes.error);
        if (attemptsRes.error) console.error('Attempts error:', attemptsRes.error);
        if (testsRes.error || attemptsRes.error) setContentLoadError(true);

        // Transform data
        const transformedClasses: Class[] = classesRes.data?.map(c => ({
          id: c.id,
          name: c.name,
          description: c.description || '',
          teacherId: c.teacher_id,
          createdAt: new Date(c.created_at),
          studentCount: c.student_count || 0,
          inviteCode: (c as any).invite_code || ''
        })) || [];

        const transformedCourses: Course[] = coursesRes.data?.map(c => ({
          id: c.id,
          name: c.name,
          description: c.description || '',
          classId: c.class_id,
          chapterCount: c.chapter_count || 0,
          createdAt: new Date(c.created_at)
        })) || [];

        const transformedChapters: Chapter[] = chaptersRes.data?.map(c => ({
          id: c.id,
          name: c.name,
          description: c.description || '',
          courseId: c.course_id,
          testCount: c.test_count || 0
        })) || [];

        const transformedTests: Test[] = testsRes.data?.map(t => ({
          id: t.id,
          title: t.title,
          duration: t.duration,
          chapterId: t.chapter_id,
          questions: (t.questions as any as Question[]) || [],
          createdAt: new Date(t.created_at),
          scheduledDate: parseDateOnly(t.scheduled_date),
          scheduledTime: t.scheduled_time || undefined,
          isScheduled: t.is_scheduled || false,
          isPro: (t as any).is_pro || false,
          isVisible: (t as any).is_visible ?? true,
          closeAfterSchedule: (t as any).close_after_schedule || false,
          singleAttempt: (t as any).single_attempt || false,
          negativeMarking: Number((t as any).negative_marking) || 0,
          shuffleQuestions: Boolean((t as any).shuffle_questions),
          shuffleOptions: Boolean((t as any).shuffle_options),
          enableProctoring: Boolean((t as any).enable_proctoring),
          proctoringWarningLimit: Number((t as any).proctoring_warning_limit) || 3,
          proctoringAutoSubmit: (t as any).proctoring_auto_submit ?? true
        })) || [];

        const attemptRows = [...(attemptsRes.data || [])];
        for (const liveAttempt of liveAttemptsRes.data || []) {
          if (!attemptRows.some((row) => row.id === liveAttempt.id)) attemptRows.push(liveAttempt);
        }
        const transformedAttempts: TestAttempt[] = attemptRows.map(a => ({
          id: a.id,
          testId: a.test_id,
          studentId: a.student_id,
          answers: a.answers || [],
          score: a.score,
          completedAt: new Date(a.completed_at || a.updated_at || a.created_at),
          timeSpent: a.time_spent,
          questionTimes: (a.question_times as any) || [],
          mediaPlayCounts: (a.question_media_plays as any) || undefined,
          status: a.status === 'in_progress' ? 'in_progress' : 'completed',
          remainingSeconds: a.remaining_seconds == null ? undefined : Number(a.remaining_seconds),
          currentQuestionIndex: Number(a.current_question_index) || 0,
          lastSeenAt: a.last_seen_at ? new Date(a.last_seen_at) : undefined,
        })) || [];

        const enrollments = enrollmentsRes.data || [];
        const enrollmentClassIds = [...new Set(enrollments.map((item) => item.class_id))];
        const idByClass: Record<string, string> = {};
        const tiers: Record<string, 'free' | 'pro'> = {};
        const expiries: Record<string, Date | null> = {};
        enrollments.forEach((item) => {
          idByClass[item.class_id] = item.student_id;
          const expiry = (item as any).subscription_expires_at;
          tiers[item.class_id] = expiry && new Date(expiry) < new Date() ? 'free' : ((item as any).tier || 'free');
          expiries[item.class_id] = expiry ? new Date(expiry) : null;
        });
        const effectiveClassIds = enrollmentClassIds.length ? enrollmentClassIds : [studentData.class_id];

        // The core data is requested in parallel. Render only after it is all ready,
        // avoiding a half-empty dashboard while tests and classes are still loading.
        setClasses(transformedClasses);
        setCourses(transformedCourses);
        setChapters(transformedChapters);
        setTests(transformedTests);
        setAttempts(transformedAttempts);
        setAllStudentIds(studentIds);
        setEnrolledClassIds(effectiveClassIds);
        setStudentIdByClass(enrollmentClassIds.length ? idByClass : { [studentData.class_id]: studentData.id });
        setStudentTiers(tiers);
        setSubscriptionExpiry(expiries);
        setSelectedClassId((current) => current !== 'all' && !effectiveClassIds.includes(current) ? 'all' : current);
        setLoadingProgress(100);
        setLoading(false);

        // These secondary settings do not delay the student from seeing tests.
        const teacherIds = Array.from(new Set(transformedClasses.map((c) => c.teacherId)));
        if (teacherIds.length) {
          const { data: settingsRows, error: settingsError } = await supabase
            .from("teacher_settings")
            .select("teacher_id, student_ai_reports_enabled, student_new_tests_enabled, student_pro_tests_enabled, student_scheduled_tests_enabled, student_completed_tests_enabled, student_portal_title")
            .in("teacher_id", teacherIds);
          if (settingsError) console.error("Student AI report settings error:", settingsError);
          else {
            setAiReportsByTeacher(
              Object.fromEntries((settingsRows || []).map((row) => [row.teacher_id, row.student_ai_reports_enabled])),
            );
            setPortalTitlesByTeacher(Object.fromEntries((settingsRows || []).map((row) => [row.teacher_id, row.student_portal_title || "Skyview Test Pro"])));
            setTestTabsByTeacher(Object.fromEntries((settingsRows || []).map((row) => [row.teacher_id, {
              newTests: row.student_new_tests_enabled,
              proTests: row.student_pro_tests_enabled,
              scheduledTests: row.student_scheduled_tests_enabled,
              completedTests: row.student_completed_tests_enabled,
            }])));
          }
        }

        // Approved (unused) re-exam permissions
        const { data: grantRows } = await supabase
          .from('reexam_requests')
          .select('test_id')
          .eq('student_id', studentData.id)
          .eq('status', 'approved')
          .is('used_at', null);
        setReexamGrants((grantRows || []).map((g: any) => g.test_id));
        
      } catch (error) {
        console.error('Error loading data:', error);
        toast.error('Error loading dashboard data');
      } finally {
        setLoading(false);
      }
    };

    loadData();
  }, [user, dataRevision]);


  // Keep the dashboard's unfinished list in sync when a teacher submits an
  // attempt from Live Monitor while the student is outside the exam screen.
  useEffect(() => {
    if (!student?.id) return;
    const channel = supabase.channel(`student-attempt-status-${student.id}`)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'test_attempts',
        filter: `student_id=eq.${student.id}`,
      }, ({ new: updated }: any) => {
        if (updated.status !== 'completed') return;
        const completedAttempt: TestAttempt = {
          id: updated.id,
          testId: updated.test_id,
          studentId: updated.student_id,
          answers: updated.answers || [],
          score: Number(updated.score) || 0,
          completedAt: new Date(updated.completed_at || updated.updated_at || Date.now()),
          timeSpent: Number(updated.time_spent) || 0,
          questionTimes: updated.question_times || [],
          mediaPlayCounts: updated.question_media_plays || undefined,
          status: 'completed',
        };
        setAttempts((previous) => [...previous.filter((attempt) => attempt.id !== completedAttempt.id), completedAttempt]);
        try {
          localStorage.removeItem(RESUME_KEY(updated.student_id, updated.test_id));
          sessionStorage.removeItem(EXAM_SESSION_KEY(updated.student_id, updated.test_id));
        } catch { /* storage cleanup is best effort */ }
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [student?.id]);

  useEffect(() => {
    let interval: NodeJS.Timeout;

    if (isTestActive && timeLeft > 0) {
      interval = setInterval(() => {
        setTimeLeft((time) => {
          if (time <= 1) {
            handleSubmitTest();
            return 0;
          }
          return time - 1;
        });
      }, 1000);
    }

    return () => clearInterval(interval);
  }, [isTestActive, timeLeft]);

  // Auto-save in-progress attempt every 10s (localStorage)
  useEffect(() => {
    if (!isTestActive || !currentTest || !student) return;
    const save = () => {
      try {
        const activeStudent = studentRef.current;
        if (!activeStudent) return;
        localStorage.setItem(
          RESUME_KEY(activeStudent.id, currentTest.id),
          JSON.stringify({
            answers: selectedAnswers,
            currentIndex: currentQuestionIndex,
            timeLeft,
            questionTimes: questionTimesRef.current.slice(0, currentTest.questions.length),
            markedQuestions,
            questionOrder: questionOrderRef.current,
            optionOrder: optionOrderRef.current,
            attemptId: currentAttemptIdRef.current,
            mediaPlayCounts: mediaPlayCountsRef.current,
            mediaPlayCountsDisplay: mediaPlayCountsDisplayRef.current,
            proctoring: { tab_switches: proctorCountsRef.current.tab, fullscreen_exits: proctorCountsRef.current.fullscreen, events: proctorEventsRef.current, media_play_counts: mediaPlayCountsRef.current },
            savedAt: Date.now(),
          })
        );
      } catch {
        /* quota — ignore */
      }
    };
    save();
    const id = setInterval(save, 10_000);
    return () => clearInterval(id);
  }, [isTestActive, currentTest, student, selectedAnswers, markedQuestions, currentQuestionIndex, timeLeft]);

  // Keep the durable attempt in sync alongside the local recovery snapshot.
  useEffect(() => {
    if (!isTestActive || !currentTest || !student || !activeAttemptId) return;
    void syncAttemptProgress();
    const id = window.setInterval(() => { void syncAttemptProgress(); }, 10_000);
    return () => window.clearInterval(id);
  }, [isTestActive, currentTest, student, activeAttemptId]);

  useEffect(() => {
    if (!isTestActive || (!currentTest?.enableProctoring && !currentTest?.isScheduled)) return;
    const recordViolation = (type: 'tab_switch' | 'fullscreen_exit') => {
      if (submittedRef.current) return;
      const now = Date.now();
      if (type === 'tab_switch' && now - lastFocusViolationRef.current < 1200) return;
      if (type === 'tab_switch') lastFocusViolationRef.current = now;
      const counts = { ...proctorCountsRef.current };
      if (type === 'tab_switch') counts.tab += 1;
      else counts.fullscreen += 1;
      proctorCountsRef.current = counts;
      setProctorCounts(counts);
      const events = [...proctorEventsRef.current, { type, at: new Date().toISOString() }];
      proctorEventsRef.current = events;
      setProctorEvents(events);
      void syncAttemptProgress();
      const total = counts.tab + counts.fullscreen;
      setProctorWarning({ type, count: total });
      if (currentTest.proctoringAutoSubmit !== false && total >= (currentTest.proctoringWarningLimit || 3)) {
        setProctorWarning(null);
        toast.error('Warning limit exceeded. Your test is being submitted.');
        void handleSubmitTest();
      }
    };
    const onVisibility = () => { if (document.hidden) recordViolation('tab_switch'); };
    const onBlur = () => {
      window.setTimeout(() => {
        if (!document.hidden && Date.now() > mediaFrameFocusGraceUntilRef.current) recordViolation('tab_switch');
      }, 150);
    };
    const onFullscreen = () => {
      // Embedded video players can temporarily change fullscreen state as part
      // of normal playback. Treat that transition like the player focus grace.
      if (!document.fullscreenElement && Date.now() > mediaFrameFocusGraceUntilRef.current) recordViolation('fullscreen_exit');
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    document.addEventListener('fullscreenchange', onFullscreen);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('fullscreenchange', onFullscreen);
    };
  }, [isTestActive, currentTest]);

  useEffect(() => {
    if (!isTestActive || !activeAttemptId || !student) return;
    const handleAttemptUpdate = (updated: any) => {
      const incomingWarning = updated.teacher_warning;
      if (incomingWarning?.at && incomingWarning.at !== lastTeacherWarningAtRef.current) {
        lastTeacherWarningAtRef.current = incomingWarning.at;
        setTeacherWarningMessage({ message: incomingWarning.message || 'Your teacher sent you a warning.', at: incomingWarning.at });
      }
      if (updated.exam_session_id && activeSessionIdRef.current && updated.exam_session_id !== activeSessionIdRef.current && updated.status === 'in_progress') {
        submittedRef.current = true;
        isTestActiveRef.current = false;
        setIsTestActive(false);
        setActiveAttemptId(null);
        currentAttemptIdRef.current = null;
        setCurrentTest(null);
        try { if (studentRef.current) localStorage.removeItem(RESUME_KEY(studentRef.current.id, currentTestRef.current?.id || '')); } catch { /* ignore */ }
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
        toast.error('This exam was opened in another tab or device. This session has been closed.');
        return;
      }
      if (updated.status !== 'completed' || submittedRef.current || !currentTestRef.current) return;
      const activeTest = currentTestRef.current;
      const canonicalAnswers = Array.isArray(updated.answers) ? updated.answers as number[] : [];
      const displayedAnswers = mapOriginalAnswersToDisplayed(canonicalAnswers, questionOrderRef.current, optionOrderRef.current);
      selectedAnswersRef.current = displayedAnswers;
      setSelectedAnswers(displayedAnswers);
      submittedRef.current = true;
      isTestActiveRef.current = false;
      const attempt: TestAttempt = {
        id: updated.id,
        testId: updated.test_id,
        studentId: updated.student_id,
        answers: canonicalAnswers,
        score: Number(updated.score) || 0,
        completedAt: new Date(updated.completed_at || Date.now()),
        timeSpent: Number(updated.time_spent) || 0,
        questionTimes: updated.question_times || [],
        mediaPlayCounts: updated.question_media_plays && typeof updated.question_media_plays === 'object'
          ? updated.question_media_plays as Record<string, number[][]>
          : mediaPlayCountsDisplayRef.current,
        status: 'completed',
        questionOrder: questionOrderRef.current,
        optionOrder: optionOrderRef.current,
      };
      setCurrentAttempt(attempt);
      setAttempts((previous) => [...previous.filter((item) => item.id !== attempt.id), attempt]);
      setTimeLeft(0);
      setIsTestActive(false);
      setActiveAttemptId(null);
      currentAttemptIdRef.current = null;
      setShowResults(true);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      try { if (studentRef.current) localStorage.removeItem(RESUME_KEY(studentRef.current.id, activeTest.id)); } catch { /* ignore */ }
      toast.info('Your teacher submitted the exam. Your result is ready.');
    };
    const channel = supabase.channel(examAttemptChannelName(activeAttemptId))
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'test_attempts', filter: `id=eq.${activeAttemptId}` }, ({ new: updated }: any) => handleAttemptUpdate(updated))
      .on('broadcast', { event: 'teacher_warning' }, ({ payload }: any) => {
        if (!payload?.at || payload.at !== lastTeacherWarningAtRef.current) {
          lastTeacherWarningAtRef.current = payload?.at || new Date().toISOString();
          setTeacherWarningMessage({ message: payload?.message || 'Your teacher sent you a warning.', at: lastTeacherWarningAtRef.current });
        }
      })
      .subscribe();
    const poll = window.setInterval(async () => {
      const { data } = await supabase.from('test_attempts').select('id,test_id,student_id,status,answers,score,completed_at,time_spent,question_times,question_media_plays,exam_session_id,teacher_warning').eq('id', activeAttemptId).maybeSingle();
      if (!data) return;
      handleAttemptUpdate(data);
      const incomingWarning = data.teacher_warning as { at?: string; message?: string } | null;
      if (incomingWarning?.at && incomingWarning.at !== lastTeacherWarningAtRef.current) {
        lastTeacherWarningAtRef.current = incomingWarning.at;
        setTeacherWarningMessage({ message: incomingWarning.message || 'Your teacher sent you a warning.', at: incomingWarning.at });
      }
    }, 4_000);
    return () => { window.clearInterval(poll); void supabase.removeChannel(channel); };
  }, [isTestActive, activeAttemptId, student]);

  useEffect(() => {
    if (!isTestActive || !currentTest || !student || typeof BroadcastChannel === 'undefined') return;
    const chapter = chapters.find((item) => item.id === currentTest.chapterId);
    const classId = chapter ? courses.find((item) => item.id === chapter.courseId)?.classId : undefined;
    const activeStudentId = (classId && studentIdByClass[classId]) || student.id;
    const channel = new BroadcastChannel(examPresenceChannelName(activeStudentId, currentTest.id));
    channel.onmessage = ({ data }) => {
      if (data?.type === 'probe' && data?.requestId) channel.postMessage({ type: 'active', requestId: data.requestId });
    };
    return () => channel.close();
  }, [isTestActive, currentTest, student, chapters, courses, studentIdByClass]);

  // Track time spent per question while the test is active.
  useEffect(() => {
    if (!isTestActive || !currentTest) return;

    const idx = currentQuestionIndex;
    const interval = window.setInterval(() => {
      if (questionTimesRef.current[idx] !== undefined) {
        questionTimesRef.current[idx] += 1;
      }
    }, 1000);

    return () => window.clearInterval(interval);
  }, [currentQuestionIndex, isTestActive, currentTest]);

  // Keep refs in sync so the abandon handler always has the latest values.
  useEffect(() => { isTestActiveRef.current = isTestActive; }, [isTestActive]);
  useEffect(() => { selectedAnswersRef.current = selectedAnswers; }, [selectedAnswers]);
  useEffect(() => { timeLeftRef.current = timeLeft; }, [timeLeft]);
  useEffect(() => { currentTestRef.current = currentTest; }, [currentTest]);
  useEffect(() => { studentRef.current = student; }, [student]);
  useEffect(() => { currentQuestionIndexRef.current = currentQuestionIndex; }, [currentQuestionIndex]);

  // Record an "unfinished" attempt when a student leaves mid-test without submitting.
  const saveUnfinishedAttempt = () => {
    const t = currentTestRef.current;
    const s = studentRef.current;
    if (!t || !s) return;
    if (!isTestActiveRef.current || submittedRef.current || abandonSavedRef.current) return;
    abandonSavedRef.current = true;

    const answers = (selectedAnswersRef.current && selectedAnswersRef.current.length)
      ? selectedAnswersRef.current
      : new Array(t.questions.length).fill(-1);
    const timeSpent = Math.max(0, t.duration * 60 - timeLeftRef.current);
    const questionTimes = questionTimesRef.current
      .slice(0, t.questions.length)
      .map(normalizeQuestionTime);

    // Keep the resumable row in progress; completion is the only terminal update.
    if (currentAttemptIdRef.current) {
      void supabase.from('test_attempts').update({
        answers: mapDisplayedAnswersToOriginal(answers, questionOrderRef.current, optionOrderRef.current),
        remaining_seconds: timeLeftRef.current,
        last_seen_at: new Date().toISOString(),
        time_spent: timeSpent,
        question_times: mapDisplayedValuesToOriginal(questionTimes, questionOrderRef.current),
        current_question_index: currentQuestionIndexRef.current,
        question_order: questionOrderRef.current,
        option_order: optionOrderRef.current,
        tab_switch_count: proctorCountsRef.current.tab,
        fullscreen_exit_count: proctorCountsRef.current.fullscreen,
        proctoring: { tab_switches: proctorCountsRef.current.tab, fullscreen_exits: proctorCountsRef.current.fullscreen, events: proctorEventsRef.current, media_play_counts: mediaPlayCountsRef.current },
        exam_session_id: activeSessionIdRef.current,
            question_media_plays: mediaPlayCountsDisplayRef.current,
      } as any).eq('id', currentAttemptIdRef.current).eq('status', 'in_progress').eq('exam_session_id', activeSessionIdRef.current);
    }
  };

  useEffect(() => {
    const handler = () => saveUnfinishedAttempt();
    window.addEventListener('beforeunload', handler);
    return () => {
      window.removeEventListener('beforeunload', handler);
      saveUnfinishedAttempt();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);





  const formatTime = (seconds: number) => {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
  };

  const handleStartTest = async (test: Test) => {
    console.log('Starting test:', test);
    const testChapter = chapters.find((chapter) => chapter.id === test.chapterId);
    const testClassId = testChapter
      ? courses.find((course) => course.id === testChapter.courseId)?.classId
      : undefined;
    const attemptStudentId = (testClassId && studentIdByClass[testClassId]) || student?.id;
    const examStudent = student && attemptStudentId
      ? { ...student, id: attemptStudentId, classId: testClassId || student.classId }
      : student;
    lastTeacherWarningAtRef.current = null;
    setTeacherWarningMessage(null);

    // Teacher-set access restrictions (closed after schedule / single attempt)
    const restriction = getRestriction(test);
    if (restriction && !reexamGrants.includes(test.id)) {
      toast.error(
        restriction === 'single'
          ? 'This test allows only one attempt. Request your teacher to reopen it.'
          : 'This test is closed after its scheduled time. Request your teacher to reopen it.'
      );
      return;
    }
    // Validate test has questions
    if (!test.questions || test.questions.length === 0) {
      toast.error("This test doesn't have any questions yet. Please contact your teacher.");
      return;
    }

    // Check if test is scheduled and not yet available
    if (test.isScheduled && test.scheduledDate) {
      const now = new Date();
      const scheduledDateTime = new Date(test.scheduledDate);

      if (test.scheduledTime) {
        const [hours, minutes] = test.scheduledTime.split(':');
        scheduledDateTime.setHours(parseInt(hours), parseInt(minutes));
      }

      if (now < scheduledDateTime) {
        toast.error(`This test is scheduled for ${format(scheduledDateTime, "PPP 'at' p")}. Please wait until then.`);
        return;
      }
    }

    // requestFullscreen must run before any awaited database call to preserve
    // the browser's user-gesture permission.
    if (test.enableProctoring || test.isScheduled) {
      try {
        if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      } catch {
        toast.error('Fullscreen is required for this proctored test. Allow fullscreen and try again.');
        return;
      }
    }

    if (restriction && reexamGrants.includes(test.id) && examStudent) {
      const { data: consumed, error: consumeError } = await supabase.rpc('consume_reexam_grant', {
        _test_id: test.id,
        _student_id: examStudent.id,
      });
      if (consumeError || !consumed) {
        leaveExamFullscreen();
        toast.error('Your re-exam permission is no longer valid. Please request again.');
        setReexamGrants(prev => prev.filter(id => id !== test.id));
        return;
      }
      setReexamGrants(prev => prev.filter(id => id !== test.id));
    }

    // Check for saved progress
    let savedAnswers: number[] | null = null;
    let savedIndex = 0;
    let savedTimeLeft = test.duration * 60;
    let savedQuestionTimes: number[] = [];
    let savedMarkedQuestions: number[] = [];
    let savedQuestionOrder: number[] | null = null;
    let savedOptionOrder: number[][] | null = null;
    let savedProgress: any = null;
    if (examStudent) {
      try {
        const raw = localStorage.getItem(RESUME_KEY(examStudent.id, test.id));
        if (raw) {
          const saved = JSON.parse(raw);
          savedProgress = saved;
          if (
            saved &&
            Array.isArray(saved.answers) &&
            saved.answers.length === test.questions.length &&
            typeof saved.timeLeft === 'number' &&
            saved.timeLeft > 0
          ) {
            const resume = window.confirm(
              `You have an unfinished attempt for "${test.title}" with ${Math.floor(saved.timeLeft / 60)}m ${saved.timeLeft % 60}s remaining. Resume?`
            );
            if (resume) {
              savedAnswers = saved.answers;
              savedIndex = Math.min(saved.currentIndex || 0, test.questions.length - 1);
              savedTimeLeft = saved.timeLeft;
              savedQuestionTimes = Array.isArray(saved.questionTimes) ? saved.questionTimes : [];
              savedMarkedQuestions = Array.isArray(saved.markedQuestions)
                ? saved.markedQuestions.filter((index: unknown) => Number.isInteger(index) && Number(index) >= 0 && Number(index) < test.questions.length).map(Number)
                : [];
              savedQuestionOrder = Array.isArray(saved.questionOrder) ? saved.questionOrder : null;
              savedOptionOrder = Array.isArray(saved.optionOrder) ? saved.optionOrder : null;
              toast.success('Resumed your previous attempt');
            } else {
              localStorage.removeItem(RESUME_KEY(examStudent.id, test.id));
            }
          }
        }
      } catch (err) {
        console.warn('Failed to read saved progress', err);
      }
    }

    let examSessionId: string | null = null;
    let serverAttempt: any = null;
    if (examStudent) {
      try {
        const sessionKey = EXAM_SESSION_KEY(examStudent.id, test.id);
        examSessionId = sessionStorage.getItem(sessionKey);
        if (!examSessionId) {
          examSessionId = typeof crypto !== 'undefined' && 'randomUUID' in crypto
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
          sessionStorage.setItem(sessionKey, examSessionId);
        }
        const { data, error } = await supabase.from('test_attempts')
          .select('id,test_id,answers,question_order,option_order,question_times,current_question_index,remaining_seconds,time_spent,proctoring,question_media_plays,exam_session_id,teacher_warning,updated_at,last_seen_at,session_conflict_count,session_conflict_events')
          .eq('student_id', examStudent.id).eq('status', 'in_progress').maybeSingle();
        if (error) throw error;
        serverAttempt = data;
        if (serverAttempt) {
          lastTeacherWarningAtRef.current = serverAttempt.teacher_warning?.at || null;
          const noteSessionConflict = async (reason: string) => {
            const event = { at: new Date().toISOString(), reason };
            const events = [...(Array.isArray(serverAttempt.session_conflict_events) ? serverAttempt.session_conflict_events : []), event].slice(-20);
            await supabase.from('test_attempts').update({
              session_conflict_count: (Number(serverAttempt.session_conflict_count) || 0) + 1,
              session_conflict_events: events,
            } as any).eq('id', serverAttempt.id).eq('status', 'in_progress');
          };
          const sameLocalAttempt = savedProgress?.attemptId === serverAttempt.id;
          if (savedProgress?.attemptId && savedProgress.attemptId !== serverAttempt.id) {
            leaveExamFullscreen();
            toast.error('This student ID already has a different active attempt. Contact your teacher before starting again.');
            return;
          }
          if (serverAttempt.exam_session_id && serverAttempt.exam_session_id !== examSessionId) {
            const lastSeenAt = serverAttempt.last_seen_at || serverAttempt.updated_at;
            const recentlyActive = lastSeenAt && Date.now() - new Date(lastSeenAt).getTime() < 30_000;
            if (recentlyActive) {
              await noteSessionConflict('another device or browser session attempted to open this exam');
              leaveExamFullscreen();
              toast.error('This student ID already has an active exam in another tab or device. Continue there, or ask the teacher to submit it.');
              return;
            }

            // Recover a stale attempt under its existing session ID. Avoid a
            // needless UPDATE that can be rejected by RLS and strand the exam.
            examSessionId = serverAttempt.exam_session_id;
            sessionStorage.setItem(sessionKey, examSessionId);
          }
          if (serverAttempt.test_id !== test.id) {
            leaveExamFullscreen();
            toast.error('Another test is still active on this student ID. Finish it or ask the teacher to close that session.');
            return;
          }
          if (await checkForOtherExamTab(examStudent.id, test.id)) {
            await noteSessionConflict('another browser tab attempted to open this exam');
            leaveExamFullscreen();
            toast.error('This exam is already open in another tab. Continue in the existing exam tab.');
            return;
          }
          if (!savedAnswers || !sameLocalAttempt) {
            savedQuestionOrder = Array.isArray(serverAttempt.question_order) ? serverAttempt.question_order as number[] : null;
            savedOptionOrder = Array.isArray(serverAttempt.option_order) ? serverAttempt.option_order as number[][] : null;
            const recoveredOrder = savedQuestionOrder || test.questions.map((_, index) => index);
            const recoveredOptions = savedOptionOrder || recoveredOrder.map((originalIndex) => test.questions[originalIndex]?.options.map((_, index) => index) || []);
            savedAnswers = mapOriginalAnswersToDisplayed(serverAttempt.answers || [], recoveredOrder, recoveredOptions);
            savedIndex = Math.max(0, Math.min(serverAttempt.current_question_index || 0, test.questions.length - 1));
            savedTimeLeft = Math.max(1, serverAttempt.remaining_seconds ?? (test.duration * 60 - (serverAttempt.time_spent || 0)));
            const canonicalTimes = serverAttempt.question_times || [];
            savedQuestionTimes = recoveredOrder.map((index) => canonicalTimes[index] || 0);
            savedProgress = { attemptId: serverAttempt.id, proctoring: serverAttempt.proctoring, mediaPlayCountsDisplay: serverAttempt.question_media_plays };
            toast.success('Recovered your saved exam from the server.');
          }
          if (!serverAttempt.exam_session_id) {
            const { data: claimed, error: claimError } = await supabase.from('test_attempts')
              .update({ exam_session_id: examSessionId } as any)
              .eq('id', serverAttempt.id).eq('status', 'in_progress').is('exam_session_id', null).select('id').maybeSingle();
            if (claimError || !claimed) {
              leaveExamFullscreen();
              toast.error('This exam session changed on another device. Reload the test list before trying again.');
              return;
            }
          }
        } else if (savedAnswers && savedProgress?.attemptId) {
          savedProgress = { ...savedProgress, attemptId: null };
        }
      } catch (error) {
        leaveExamFullscreen();
        console.error('Could not verify the active exam session:', error);
        toast.error('Could not verify this student ID’s active exam. Check the Live Monitor migration and retry.');
        return;
      }
    }

    const preparedQuestionTimes = savedQuestionTimes.length
      ? savedQuestionTimes.slice(0, test.questions.length).concat(new Array(Math.max(0, test.questions.length - savedQuestionTimes.length)).fill(0))
      : new Array(test.questions.length).fill(0);
    const qOrder = savedQuestionOrder?.length === test.questions.length
      ? savedQuestionOrder
      : deterministicOrder(test.questions.length, `${examStudent?.id || user?.id}:${test.id}:questions`, !!test.shuffleQuestions);
    const oOrder = savedOptionOrder?.length === test.questions.length
      ? savedOptionOrder
      : qOrder.map((originalIndex, displayIndex) => deterministicOrder(
          test.questions[originalIndex]?.options?.length || 0,
          `${examStudent?.id || user?.id}:${test.id}:options:${displayIndex}`,
          !!test.shuffleOptions,
        ));
    const initialAnswers = savedAnswers || new Array(test.questions.length).fill(-1);
    const existingProctoring = savedAnswers ? savedProgress?.proctoring : null;
    const counts = { tab: Number(existingProctoring?.tab_switches) || 0, fullscreen: Number(existingProctoring?.fullscreen_exits) || 0 };
    let attemptId: string | null = serverAttempt?.id || (savedAnswers ? savedProgress?.attemptId || null : null);
    if (!attemptId && examStudent) {
      const { data, error } = await supabase.from('test_attempts').insert({
        test_id: test.id,
        student_id: examStudent.id,
        answers: mapDisplayedAnswersToOriginal(initialAnswers, qOrder, oOrder),
        score: 0,
        time_spent: 0,
        question_times: mapDisplayedValuesToOriginal(preparedQuestionTimes, qOrder),
        current_question_index: savedIndex,
        status: 'in_progress',
        remaining_seconds: savedTimeLeft,
        question_order: qOrder,
        option_order: oOrder,
        proctoring: { tab_switches: counts.tab, fullscreen_exits: counts.fullscreen, events: proctorEventsRef.current },
        tab_switch_count: counts.tab,
        fullscreen_exit_count: counts.fullscreen,
        exam_session_id: examSessionId,
      } as any).select('id').single();
      if (error || !data) {
        console.error('Could not create the live attempt:', error);
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
        toast.error('Could not start the exam. Check your connection, the Live Monitor migration, or whether this student ID already has an active attempt.');
        return;
      }
      attemptId = data.id;
    }

    questionTimesRef.current = preparedQuestionTimes;
    questionOrderRef.current = qOrder;
    optionOrderRef.current = oOrder;
    setQuestionOrder(qOrder);
    setOptionOrder(oOrder);
    proctorCountsRef.current = counts;
    setProctorCounts(counts);
    proctorEventsRef.current = Array.isArray(existingProctoring?.events) ? existingProctoring.events : [];
    setProctorEvents(proctorEventsRef.current);
    currentAttemptIdRef.current = attemptId;
    activeSessionIdRef.current = examSessionId;
    setActiveAttemptId(attemptId);
    questionStartRef.current = Date.now();
    submittedRef.current = false;
    submittingRef.current = false;
    setIsSubmitting(false);
    abandonSavedRef.current = false;
    isTestActiveRef.current = true;
    currentTestRef.current = test;
    studentRef.current = examStudent;
    selectedAnswersRef.current = initialAnswers;
    timeLeftRef.current = savedTimeLeft;
    setCurrentTest(test);
    setCurrentQuestionIndex(savedIndex);
    currentQuestionIndexRef.current = savedIndex;
    setSelectedAnswers(initialAnswers);
    const serverMediaPlays = serverAttempt?.question_media_plays;
    const restoredMediaDisplay = savedProgress?.mediaPlayCountsDisplay || (
      serverMediaPlays && typeof serverMediaPlays === 'object'
        ? Object.fromEntries(Object.entries(serverMediaPlays as Record<string, unknown>).map(([kind, value]) => {
            if (Array.isArray(value) && value.some((entry) => typeof entry === 'number')) {
              // Migrate legacy per-question totals into display-order rows.
              return [kind, questionOrderRef.current.map((originalIndex) => {
                const row = new Array(test.questions.length).fill(0);
                row[originalIndex] = Number(value[originalIndex]) || 0;
                return row;
              })];
            }
            return [kind, value];
          }))
        : {}
    );
    const restoredMediaCounts = savedProgress?.mediaPlayCounts || existingProctoring?.media_play_counts ||
      Object.fromEntries(Object.entries(restoredMediaDisplay as Record<string, number[][]>).map(([kind, slots]) => [
        kind,
        Array.from({ length: test.questions.length }, (_, originalIndex) =>
          (Array.isArray(slots) ? slots : []).reduce((total, slot) => total + (Number(slot?.[originalIndex]) || 0), 0),
        ),
      ]));
    mediaPlayCountsRef.current = restoredMediaCounts;
    setMediaPlayCounts(restoredMediaCounts);
    mediaPlayCountsDisplayRef.current = restoredMediaDisplay;
    setMarkedQuestions(savedMarkedQuestions);
    setTimeLeft(savedTimeLeft);
    setIsTestActive(true);
    setShowResults(false);
    if (examStudent && attemptId) {
      try {
        const raw = localStorage.getItem(RESUME_KEY(examStudent.id, test.id));
        const progress = raw ? JSON.parse(raw) : {};
        localStorage.setItem(RESUME_KEY(examStudent.id, test.id), JSON.stringify({ ...progress, answers: initialAnswers, attemptId }));
      } catch { /* local recovery remains best effort */ }
    }

    toast.success(savedAnswers ? "Test resumed!" : "Test started! Good luck!");
  };

  const handleAnswerSelect = (answerIndex: number) => {
    const newAnswers = [...selectedAnswers];
    newAnswers[currentQuestionIndex] = answerIndex;
    selectedAnswersRef.current = newAnswers;
    setSelectedAnswers(newAnswers);
    void syncAttemptProgress();
  };

  const recordMediaPlay = (kind: 'video' | 'audio', originalIndex: number) => {
    const next = { ...mediaPlayCountsRef.current, [kind]: [...(mediaPlayCountsRef.current[kind] || [])] };
    next[kind][originalIndex] = (next[kind][originalIndex] || 0) + 1;
    mediaPlayCountsRef.current = next;
    setMediaPlayCounts(next);
    const displayNext = { ...mediaPlayCountsDisplayRef.current, [kind]: [...(mediaPlayCountsDisplayRef.current[kind] || [])] };
    const displayIndex = currentQuestionIndexRef.current;
    if (!Array.isArray(displayNext[kind][displayIndex])) displayNext[kind][displayIndex] = [];
    displayNext[kind][displayIndex][originalIndex] = next[kind][originalIndex];
    mediaPlayCountsDisplayRef.current = displayNext;
    try {
      const activeStudent = studentRef.current;
      const activeTest = currentTestRef.current;
      if (activeStudent && activeTest) {
        const key = RESUME_KEY(activeStudent.id, activeTest.id);
        const saved = JSON.parse(localStorage.getItem(key) || '{}');
        localStorage.setItem(key, JSON.stringify({ ...saved, mediaPlayCounts: next, mediaPlayCountsDisplay: displayNext }));
      }
    } catch { /* local answer recovery should continue if storage is unavailable */ }
    void syncAttemptProgress();
  };

  const selectAnswerAtQuestion = (questionIndex: number, answerIndex: number) => {
    const newAnswers = [...selectedAnswers];
    newAnswers[questionIndex] = answerIndex;
    selectedAnswersRef.current = newAnswers;
    currentQuestionIndexRef.current = questionIndex;
    setCurrentQuestionIndex(questionIndex);
    setSelectedAnswers(newAnswers);
    void syncAttemptProgress();
  };

  const goToQuestion = (questionIndex: number) => {
    currentQuestionIndexRef.current = questionIndex;
    setCurrentQuestionIndex(questionIndex);
    void syncAttemptProgress();
  };

  const toggleQuestionMark = () => {
    setMarkedQuestions((current) => current.includes(currentQuestionIndex)
      ? current.filter((index) => index !== currentQuestionIndex)
      : [...current, currentQuestionIndex]);
  };

  const handleNextQuestion = () => {
    if (currentTest && currentQuestionIndex < currentTest.questions.length - 1) {
      const nextIndex = currentQuestionIndex + 1;
      currentQuestionIndexRef.current = nextIndex;
      setCurrentQuestionIndex(nextIndex);
      void syncAttemptProgress();
    }
  };

  const handlePreviousQuestion = () => {
    if (currentQuestionIndex > 0) {
      const previousIndex = currentQuestionIndex - 1;
      currentQuestionIndexRef.current = previousIndex;
      setCurrentQuestionIndex(previousIndex);
      void syncAttemptProgress();
    }
  };

  const handleSubmitTest = async () => {
    const activeStudent = studentRef.current;
    if (!currentTest || !activeStudent || submittingRef.current) return;

    // Lock synchronously: React state alone cannot prevent two rapid clicks
    // before the button has re-rendered as disabled.
    submittingRef.current = true;
    setIsSubmitting(true);

    // Mark as submitted so the abandon handler does not also record it as unfinished.
    submittedRef.current = true;
    isTestActiveRef.current = false;

    const penalty = (currentTest as any).negativeMarking || 0;
    const canonicalAnswers = mapDisplayedAnswersToOriginal(selectedAnswers, questionOrderRef.current, optionOrderRef.current);
    const rawScore = canonicalAnswers.reduce((total, answer, index) => {
      if (answer === currentTest.questions[index].correctAnswer) return total + 1;
      if (answer !== undefined && answer !== null && answer >= 0) return total - penalty;
      return total;
    }, 0);
    const score = Math.max(0, rawScore);

    const percentage = Math.round((score / currentTest.questions.length) * 100);
    const timeSpent = (currentTest.duration * 60) - timeLeft;

    const questionTimes = mapDisplayedValuesToOriginal(questionTimesRef.current.slice(0, currentTest.questions.length).map(normalizeQuestionTime), questionOrderRef.current);

    try {
      const completionPayload = {
          score: percentage,
          answers: canonicalAnswers,
          time_spent: timeSpent,
          question_times: questionTimes,
          current_question_index: currentQuestionIndexRef.current,
          status: 'completed',
          remaining_seconds: 0,
          last_seen_at: new Date().toISOString(),
          question_order: questionOrderRef.current,
          option_order: optionOrderRef.current,
          tab_switch_count: proctorCountsRef.current.tab,
          fullscreen_exit_count: proctorCountsRef.current.fullscreen,
          proctoring: { tab_switches: proctorCountsRef.current.tab, fullscreen_exits: proctorCountsRef.current.fullscreen, events: proctorEventsRef.current },
          exam_session_id: activeSessionIdRef.current,
          question_media_plays: mediaPlayCountsDisplayRef.current,
        } as any;
      if (!currentAttemptIdRef.current) {
        const { data: startedAttempt, error: startError } = await supabase.from('test_attempts').insert({
          test_id: currentTest.id,
          student_id: activeStudent.id,
          answers: canonicalAnswers,
          score: 0,
          time_spent: 0,
          question_times: questionTimes,
          status: 'in_progress',
          remaining_seconds: timeLeft,
          current_question_index: currentQuestionIndexRef.current,
          question_order: questionOrderRef.current,
          option_order: optionOrderRef.current,
          exam_session_id: activeSessionIdRef.current,
        } as any).select('id').single();
        if (startError) throw startError;
        currentAttemptIdRef.current = startedAttempt.id;
      }
      const response = await supabase.from('test_attempts').update(completionPayload)
        .eq('id', currentAttemptIdRef.current).eq('status', 'in_progress').eq('exam_session_id', activeSessionIdRef.current).select().single();
      const { data, error } = response;

      if (error) throw error;

      // Clear saved progress on successful submission
      try {
        localStorage.removeItem(RESUME_KEY(activeStudent.id, currentTest.id));
      } catch { /* ignore */ }

      const attempt: TestAttempt = {
        id: data.id,
        testId: data.test_id,
        studentId: data.student_id,
        answers: data.answers || [],
        score: data.score,
        completedAt: new Date(data.completed_at),
        timeSpent: data.time_spent,
        questionTimes: data.question_times || [],
        mediaPlayCounts: mediaPlayCountsDisplayRef.current,
        status: 'completed',
        questionOrder: questionOrderRef.current,
        optionOrder: optionOrderRef.current,
      };

      // Replace the in-progress entry with this completed version so the
      // unfinished tab updates immediately without requiring a reload.
      setAttempts((previous) => [...previous.filter((item) => item.id !== attempt.id), attempt]);
      setCurrentAttempt(attempt);
      setIsTestActive(false);
      setShowResults(true);
      currentAttemptIdRef.current = null;
      setActiveAttemptId(null);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      toast.success(`Test completed! Score: ${percentage}%`);
    } catch (error) {
      console.error('Error saving test attempt:', error);
      toast.error('Error saving test results');
      // Let the student retry only when the request itself failed.
      submittedRef.current = false;
      isTestActiveRef.current = true;
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const getTestProgress = () => {
    if (!currentTest) return 0;
    return ((currentQuestionIndex + 1) / currentTest.questions.length) * 100;
  };

  const getCourseProgress = (courseId: string) => {
    const courseChapters = chapters.filter(chapter => chapter.courseId === courseId);
    const courseTests = tests.filter(test => 
      courseChapters.some(chapter => chapter.id === test.chapterId)
    );
    const courseAttempts = attempts.filter(attempt => attempt.status === 'completed' &&
      courseTests.some(test => test.id === attempt.testId)
    );
    return courseTests.length > 0 ? (courseAttempts.length / courseTests.length) * 100 : 0;
  };

  const getChapterName = (chapterId: string) => {
    return chapters.find(chapter => chapter.id === chapterId)?.name || "Unknown Chapter";
  };

  const getCourseName = (chapterId: string) => {
    const chapter = chapters.find(ch => ch.id === chapterId);
    return chapter ? courses.find(course => course.id === chapter.courseId)?.name || "Unknown Course" : "Unknown Course";
  };

  const getTestClassName = (chapterId: string) => {
    const chapter = chapters.find(ch => ch.id === chapterId);
    const course = chapter ? courses.find(c => c.id === chapter.courseId) : undefined;
    return course ? classes.find(cls => cls.id === course.classId)?.name || "Unknown Class" : "Unknown Class";
  };

  const getTestClassId = (chapterId: string) => {
    const chapter = chapters.find(ch => ch.id === chapterId);
    const course = chapter ? courses.find(c => c.id === chapter.courseId) : undefined;
    return course?.classId || '';
  };

  // Teacher-set access restrictions
  const getRestriction = (test: Test): null | 'closed' | 'single' => {
    if (test.singleAttempt && completedAttempts.some(a => a.testId === test.id)) return 'single';
    if (test.closeAfterSchedule && test.isScheduled) {
      const start = getScheduledDateTime(test);
      if (start) {
        const end = new Date(start.getTime() + (test.duration || 0) * 60 * 1000);
        if (new Date() > end) return 'closed';
      }
    }
    return null;
  };

  const isRestricted = (test: Test) => getRestriction(test) !== null && !reexamGrants.includes(test.id);

  const renderStartButton = (test: Test, label: string) => {
    if (isRestricted(test)) {
      const reason = getRestriction(test);
      return student ? (
        <div className="flex flex-col items-end gap-1">
          <span className="text-xs text-muted-foreground">
            {reason === 'single' ? 'Single attempt only' : 'Closed after scheduled time'}
          </span>
          <ReexamRequestButton
            testId={test.id}
            testTitle={test.title}
            studentId={student.id}
            classId={getTestClassId(test.chapterId)}
            onApproved={() => setReexamGrants(prev => prev.includes(test.id) ? prev : [...prev, test.id])}
          />
        </div>
      ) : (
        <Button size="sm" variant="outline" disabled><Lock className="h-4 w-4 mr-2" />Closed</Button>
      );
    }
    return (
      <Button size="sm" onClick={() => handleStartTest(test)}>
        <Play className="h-4 w-4 mr-2" />{label}
      </Button>
    );
  };


  // Filter tests based on student enrollments (multi-class support)
  useEffect(() => {
    const loadEnrollments = async () => {
      if (!user?.email) return;
      
      // Get ALL student records for this email (one per class)
      const { data: allStudents } = await supabase
        .from('students')
        .select('id, class_id')
        .eq('email', user.email);
      
      if (allStudents && allStudents.length > 0) {
        const studentIds = allStudents.map(s => s.id);
        setAllStudentIds(studentIds);
        
        // Load tiers from enrollments for all student IDs
        const { data: enrollments } = await supabase
          .from('student_enrollments')
          .select('student_id, class_id, tier, subscription_expires_at')
          .in('student_id', studentIds);
        
        if (enrollments && enrollments.length > 0) {
          const classIds = [...new Set(enrollments.map(e => e.class_id))];
          const idByClass: Record<string, string> = {};
          const tiers: Record<string, 'free' | 'pro'> = {};
          const expiries: Record<string, Date | null> = {};
          enrollments.forEach(e => {
            idByClass[e.class_id] = e.student_id;
            const expiry = (e as any).subscription_expires_at;
            const isExpired = expiry && new Date(expiry) < new Date();
            tiers[e.class_id] = isExpired ? 'free' : ((e as any).tier || 'free');
            expiries[e.class_id] = expiry ? new Date(expiry) : null;
          });
          setEnrolledClassIds(classIds);
          setStudentIdByClass(idByClass);
          setStudentTiers(tiers);
          setSubscriptionExpiry(expiries);
          setSelectedClassId(current => current !== 'all' && !classIds.includes(current) ? 'all' : current);
        } else if (student) {
          // Backward compatibility for older student records created before
          // the multi-class enrollment table was introduced.
          setEnrolledClassIds([student.classId]);
          setAllStudentIds([student.id]);
          setStudentIdByClass({ [student.classId]: student.id });
        }
      } else if (student) {
        setEnrolledClassIds([student.classId]);
        setAllStudentIds([student.id]);
      }
    };
    loadEnrollments();

    const channel = supabase
      .channel(`student-enrollments-${user?.id || 'anonymous'}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'student_enrollments' }, () => {
        loadEnrollments();
        setDataRevision((revision) => revision + 1);
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [user, student]);

  useEffect(() => {
    const channel = supabase
      .channel(`student-content-${user?.id || 'anonymous'}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'classes' }, () => setDataRevision((revision) => revision + 1))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'courses' }, () => setDataRevision((revision) => revision + 1))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chapters' }, () => setDataRevision((revision) => revision + 1))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tests' }, () => setDataRevision((revision) => revision + 1))
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user]);

  const isProStudent = Object.values(studentTiers).some(t => t === 'pro');

  const availableTests = tests.filter(test => {
    if (test.isVisible === false) return false;
    const chapter = chapters.find(ch => ch.id === test.chapterId);
    const course = chapter ? courses.find(c => c.id === chapter.courseId) : null;
    if (!course || !enrolledClassIds.includes(course.classId)) return false;
    if (selectedClassId !== 'all' && course.classId !== selectedClassId) return false;
    return true;
  });

  const handleLogout = async () => {
    await signOut();
  };

  // Force re-render every second so countdown timers update live
  const [, setTick] = useState(0);
  useEffect(() => {
    const interval = setInterval(() => setTick(t => t + 1), 1000);
    return () => clearInterval(interval);
  }, []);

  const getScheduledDateTime = (test: Test): Date | null => {
    if (!test.isScheduled || !test.scheduledDate) return null;
    const dateStr = formatDateOnly(test.scheduledDate);
    if (!dateStr) return null;
    const timeStr = test.scheduledTime || '00:00:00';
    const parts = timeStr.split(':');
    const [year, month, day] = dateStr.split('-').map(Number);
    return new Date(year, month - 1, day, parseInt(parts[0]), parseInt(parts[1]), 0);
  };

  const isTestAvailable = (test: Test) => {
    const scheduledDateTime = getScheduledDateTime(test);
    if (!scheduledDateTime) return true;
    return new Date() >= scheduledDateTime;
  };

  const getCountdown = (test: Test): string => {
    const scheduledDateTime = getScheduledDateTime(test);
    if (!scheduledDateTime) return '';
    const diff = scheduledDateTime.getTime() - new Date().getTime();
    if (diff <= 0) return '';
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    const seconds = Math.floor((diff % (1000 * 60)) / 1000);
    if (days > 0) return `${days}d ${hours}h ${minutes}m`;
    if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
    return `${minutes}m ${seconds}s`;
  };

  const isAiReportEnabled = (test: Test) => {
    const chapter = chapters.find((item) => item.id === test.chapterId);
    const course = courses.find((item) => item.id === chapter?.courseId);
    const teacherId = classes.find((item) => item.id === course?.classId)?.teacherId;
    return teacherId ? aiReportsByTeacher[teacherId] ?? true : true;
  };

  const isTestTabEnabled = (test: Test, tab: "newTests" | "proTests" | "scheduledTests" | "completedTests") => {
    const chapter = chapters.find((item) => item.id === test.chapterId);
    const course = courses.find((item) => item.id === chapter?.courseId);
    const teacherId = classes.find((item) => item.id === course?.classId)?.teacherId;
    return teacherId ? testTabsByTeacher[teacherId]?.[tab] ?? true : true;
  };

  const completedAttempts = attempts.filter((attempt) => attempt.status === 'completed');
  const unfinishedAttempts = attempts.filter((attempt) => attempt.status === 'in_progress' || attempt.status === 'unfinished');
  const scheduledTests = availableTests.filter(test => test.isScheduled && !completedAttempts.some(a => a.testId === test.id) && !unfinishedAttempts.some(a => a.testId === test.id) && isTestTabEnabled(test, "scheduledTests"));
  const readyTests = availableTests.filter(test => !test.isScheduled || isTestAvailable(test));
  const completedTests = readyTests.filter(test => completedAttempts.some(a => a.testId === test.id) && isTestTabEnabled(test, "completedTests"));
  const newFreeTests = readyTests.filter(test => !test.isPro && !test.isScheduled && !completedAttempts.some(a => a.testId === test.id) && !unfinishedAttempts.some(a => a.testId === test.id) && isTestTabEnabled(test, "newTests"));
  const newProTests = readyTests.filter(test => test.isPro && !test.isScheduled && !completedAttempts.some(a => a.testId === test.id) && !unfinishedAttempts.some(a => a.testId === test.id) && isTestTabEnabled(test, "proTests"));
  const freeTests = newFreeTests;
  const proTests = newProTests;
  // Tab visibility is a teacher setting, not dependent on whether the tab has
  // a test today. Otherwise an allowed tab disappears and leaves a blank bar.
  const enrolledTeacherIds = Array.from(new Set(
    classes.filter((item) => enrolledClassIds.includes(item.id)).map((item) => item.teacherId),
  ));
  const isPortalTabEnabled = (tab: "newTests" | "proTests" | "scheduledTests" | "completedTests") =>
    enrolledTeacherIds.length === 0 || enrolledTeacherIds.some((teacherId) => testTabsByTeacher[teacherId]?.[tab] ?? true);
  const showNewTab = isPortalTabEnabled("newTests");
  const showProTab = isPortalTabEnabled("proTests");
  const showScheduledTab = isPortalTabEnabled("scheduledTests");
  const showCompletedTab = isPortalTabEnabled("completedTests");
  const showUnfinishedTab = unfinishedAttempts.length > 0;
  // If teachers hide New Tests, take students straight to Scheduled Tests before Pro/Done.
  const initialTestTab = showUnfinishedTab ? "unfinished" : showNewTab ? "free" : showScheduledTab ? "scheduled" : showProTab ? "pro" : "completed";

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="flex flex-col items-center gap-3 rounded-xl border bg-card px-8 py-7 shadow-sm">
          <Loader2 className="h-9 w-9 animate-spin text-primary" aria-label="Loading" />
          <div className="flex w-full items-center justify-between text-lg font-semibold"><span>Loading your dashboard</span><span>{loadingProgress}%</span></div>
          <Progress value={loadingProgress} className="h-2 w-full" aria-label={`Dashboard loading ${loadingProgress}%`} />
          <div className="text-sm text-muted-foreground">Preparing your tests and learning plan…</div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center space-y-4">
          <div className="text-lg font-medium">Authentication Required</div>
          <div className="text-muted-foreground">Please log in to access the student dashboard</div>
        </div>
      </div>
    );
  }

  // Answer sheet view
  if (viewingAnswerSheet) {
    return (
      <AnswerSheetView
        attempt={viewingAnswerSheet.attempt}
        test={viewingAnswerSheet.test}
        studentName={student?.name || user?.email || 'Student'}
        onBack={() => setViewingAnswerSheet(null)}
        aiReportEnabled={isAiReportEnabled(viewingAnswerSheet.test)}
      />
    );
  }

  // Check for active test BEFORE checking student profile
  if (isTestActive && currentTest) {
    const originalQuestionIndex = questionOrder[currentQuestionIndex] ?? currentQuestionIndex;
    const question = currentTest.questions[originalQuestionIndex];
    const displayedOptionOrder = optionOrder[currentQuestionIndex] || question.options.map((_, index) => index);
    
    return (
      <div className="min-h-screen bg-background">
        <div className="container mx-auto px-4 py-8">
          <div className="max-w-6xl mx-auto">
            <div className="flex justify-end mb-3">
              <Button size="sm" variant={omrMode ? "default" : "outline"} onClick={() => setOmrMode((value) => !value)}>
                {omrMode ? "Standard CBT view" : "OMR bubble sheet"}
              </Button>
            </div>
            <Card className="mb-6">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle>{currentTest.title}</CardTitle>
                    <CardDescription>
                      Question {currentQuestionIndex + 1} of {currentTest.questions.length}
                    </CardDescription>
                  </div>
                  <div className="text-right">
                    <div className="flex items-center space-x-2 text-lg font-mono">
                      <Clock className="h-5 w-5" />
                      <span className={timeLeft < 300 ? "text-destructive" : ""}>
                        {formatTime(timeLeft)}
                      </span>
                    </div>
                  </div>
                </div>
                <Progress value={getTestProgress()} className="mt-4" />
              </CardHeader>
            </Card>

            <div className={`grid gap-6 ${omrMode ? "lg:grid-cols-[minmax(0,1fr)_minmax(280px,420px)]" : "lg:grid-cols-[minmax(0,1fr)_260px]"}`}>
            <Card>
              <CardHeader>
                <CardTitle className="text-xl"><RichTextDisplay content={question.question} as="div" /></CardTitle>
                {question.questionImage && <img src={question.questionImage} alt={`Question ${currentQuestionIndex + 1}`} className="mt-3 max-h-72 max-w-full rounded-lg object-contain" />}
              </CardHeader>
              <CardContent className="space-y-4">
                <QuestionMediaPlayer
                  key={`${currentQuestionIndex}-${originalQuestionIndex}-${question.videoUrl || question.audioUrl || ''}`}
                  videoUrl={question.videoUrl}
                  audioUrl={question.audioUrl}
                  videoPlayCount={mediaPlayCountsDisplayRef.current.video?.[currentQuestionIndex]?.[originalQuestionIndex] || 0}
                  audioPlayCount={mediaPlayCountsDisplayRef.current.audio?.[currentQuestionIndex]?.[originalQuestionIndex] || 0}
                  onVideoPlay={() => recordMediaPlay('video', originalQuestionIndex)}
                  // A click inside YouTube's cross-origin iframe blurs the exam
                  // window for the duration of playback. Keep that focus change
                  // exempt while the student is interacting with the player.
                  onVideoFocus={() => { mediaFrameFocusGraceUntilRef.current = Date.now() + 60_000; }}
                  onAudioPlay={() => recordMediaPlay('audio', originalQuestionIndex)}
                />
                <div className="grid gap-3">
                  {displayedOptionOrder.map((originalOptionIndex, index) => {
                    const option = question.options[originalOptionIndex];
                    return (
                    <Button
                      key={index}
                      variant={selectedAnswers[currentQuestionIndex] === index ? "default" : "outline"}
                      className="justify-start text-left h-auto p-4"
                      onClick={() => handleAnswerSelect(index)}
                      disabled={isSubmitting}
                    >
                      <span className="font-semibold mr-3">{String.fromCharCode(65 + index)}.</span>
                      <RichTextDisplay content={option} />
                    </Button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap justify-between gap-3 pt-6">
                  <Button 
                    variant="outline" 
                    onClick={handlePreviousQuestion}
                    disabled={currentQuestionIndex === 0 || isSubmitting}
                  >
                    Previous
                  </Button>
                  
                  <div className="flex flex-wrap gap-3">
                    <Button
                      variant={markedQuestions.includes(currentQuestionIndex) ? "default" : "outline"}
                      className={markedQuestions.includes(currentQuestionIndex) ? "bg-warning text-warning-foreground hover:bg-warning/90" : ""}
                      onClick={toggleQuestionMark}
                      disabled={isSubmitting}
                    >
                      <Flag className="mr-2 h-4 w-4" />
                      {markedQuestions.includes(currentQuestionIndex) ? "Marked" : "Mark for review"}
                    </Button>
                    {currentQuestionIndex === currentTest.questions.length - 1 ? (
                      <Button 
                        onClick={handleSubmitTest}
                        className="bg-success hover:bg-success/90"
                        disabled={isSubmitting}
                      >
                        {isSubmitting ? "Submitting..." : "Final Submit"}
                      </Button>
                    ) : (
                      <Button onClick={handleNextQuestion} disabled={isSubmitting}>
                        {isAnswered(selectedAnswers[currentQuestionIndex]) ? "Next" : "Skip"}
                      </Button>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card className="h-fit lg:sticky lg:top-6">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">{omrMode ? "OMR Bubble Sheet" : <><Flag className="h-4 w-4 text-warning" /> Question palette</>}</CardTitle>
                <CardDescription>{markedQuestions.length} marked for review · fill one bubble per question</CardDescription>
              </CardHeader>
              <CardContent>
                {omrMode ? <div className="max-h-[65vh] space-y-2 overflow-auto pr-1">
                  {questionOrder.map((originalIndex, displayIndex) => (
                    <div key={displayIndex} className="flex items-center gap-2 rounded-md border p-2">
                          <Button size="sm" variant="ghost" className="h-8 w-8 shrink-0 p-0" onClick={() => goToQuestion(displayIndex)} aria-label={`Go to question ${displayIndex + 1}`}>{displayIndex + 1}</Button>
                      <div className="flex flex-1 justify-around">
                        {(optionOrder[displayIndex] || currentTest.questions[originalIndex].options.map((_, index) => index)).map((originalOption, displayedOption) => (
                          <button key={displayedOption} type="button" aria-label={`Question ${displayIndex + 1}, option ${String.fromCharCode(65 + displayedOption)}`} onClick={() => selectAnswerAtQuestion(displayIndex, displayedOption)} className={`h-8 w-8 rounded-full border text-xs font-semibold ${selectedAnswers[displayIndex] === displayedOption ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted"}`}>{String.fromCharCode(65 + displayedOption)}</button>
                        ))}
                      </div>
                      <span className="text-[10px] text-muted-foreground">{currentTest.questions[originalIndex].options.length} choices</span>
                    </div>
                  ))}
                </div> : <div className="grid grid-cols-5 gap-2">
                  {currentTest.questions.map((_, index) => {
                    const answered = isAnswered(selectedAnswers[index]);
                    const marked = markedQuestions.includes(index);
                    const current = index === currentQuestionIndex;
                    return (
                      <Button
                        key={index}
                        size="sm"
                        variant="outline"
                        title={`Question ${index + 1}${marked ? ' — marked for review' : ''}${answered ? ' — answered' : ' — not answered'}`}
                        onClick={() => goToQuestion(index)}
                        disabled={isSubmitting}
                        className={`relative h-10 p-0 font-semibold ${
                          current ? 'border-primary ring-2 ring-primary/30' : marked ? 'border-warning bg-warning/15 text-warning-foreground' : answered ? 'border-success bg-success text-success-foreground hover:bg-success/90' : 'bg-muted/30'
                        }`}
                      >
                        {index + 1}
                        {marked && <Flag className="absolute -right-1 -top-1 h-3 w-3 fill-warning text-warning" />}
                      </Button>
                    );
                  })}
                </div>}
                <div className="mt-4 space-y-2 text-xs text-muted-foreground">
                  <p className="flex items-center gap-2"><span className="h-3 w-3 rounded border border-success bg-success" /> Answered</p>
                  <p className="flex items-center gap-2"><span className="h-3 w-3 rounded border border-warning bg-warning/15" /> Marked for review</p>
                  <p className="flex items-center gap-2"><span className="h-3 w-3 rounded border bg-muted/30" /> Not answered</p>
                </div>
              </CardContent>
            </Card>
            </div>
          </div>
        </div>
        <Dialog open={!!proctorWarning} onOpenChange={(open) => { if (!open) setProctorWarning(null); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Exam focus warning</DialogTitle>
              <DialogDescription>
                {proctorWarning?.type === 'fullscreen_exit' ? 'Fullscreen mode was exited.' : 'A tab switch or window focus change was detected.'}
                {' '}Warning {proctorWarning?.count} of {currentTest.proctoringWarningLimit || 3}.{currentTest.proctoringAutoSubmit === false ? ' Warnings are being recorded; your test will not auto-submit.' : ' The test will submit automatically when the warning limit is reached.'}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter><Button onClick={() => { setProctorWarning(null); if (currentTest.enableProctoring && !document.fullscreenElement) void document.documentElement.requestFullscreen().catch(() => {}); }}>Return to exam</Button></DialogFooter>
          </DialogContent>
        </Dialog>
        <Dialog open={!!teacherWarningMessage} onOpenChange={(open) => { if (!open) setTeacherWarningMessage(null); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Message from your teacher</DialogTitle>
              <DialogDescription className="text-base text-foreground">{teacherWarningMessage?.message}</DialogDescription>
            </DialogHeader>
            <p className="text-xs text-muted-foreground">{teacherWarningMessage?.at ? format(new Date(teacherWarningMessage.at), 'PPpp') : ''}</p>
            <DialogFooter><Button onClick={() => setTeacherWarningMessage(null)}>I understand</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  // Check for results view
  if (showResults && currentTest && currentAttempt) {
    const resultQuestions = questionOrder.map((originalIndex, displayIndex) => {
      const originalQuestion = currentTest.questions[originalIndex];
      const order = optionOrder[displayIndex] || originalQuestion.options.map((_, index) => index);
      return { ...originalQuestion, options: order.map((index) => originalQuestion.options[index]), correctAnswer: order.indexOf(originalQuestion.correctAnswer) };
    });
    return (
      <div className="min-h-screen bg-background">
        <div className="container mx-auto px-4 py-8">
          <div className="max-w-4xl mx-auto">
            <div className="flex justify-end mb-4">
              {isAiReportEnabled(currentTest) && (
                <Button onClick={() => setViewingAnswerSheet({ attempt: currentAttempt, test: currentTest })} variant="secondary" size="sm" className="mr-2">
                  <Sparkles className="h-4 w-4 sm:mr-2" />
                  <span className="hidden sm:inline">AI Report</span>
                </Button>
              )}
              <Button onClick={handlePrintResult} variant="outline" size="sm" className="mr-2" title="Print result">
                <Printer className="h-4 w-4 sm:mr-2" />
                <span className="hidden sm:inline">Print</span>
              </Button>
              <Button onClick={handleDownloadResultPdf} disabled={downloadingPdf} variant="outline" size="sm" title="Download as PDF">
                <Download className="h-4 w-4 sm:mr-2" />
                <span className="hidden sm:inline">{downloadingPdf ? "Preparing..." : "Download as PDF"}</span>
              </Button>
            </div>
            <div ref={resultRef} className="student-result-print bg-background">
            <Card className="mb-6">
              <CardHeader className="text-center">
                <div className="w-16 h-16 bg-success/10 rounded-full flex items-center justify-center mx-auto mb-4">
                  <Trophy className="h-8 w-8 text-success" />
                </div>
                <CardTitle className="text-2xl">Test Completed!</CardTitle>
                <CardDescription className="text-lg">
                  {currentTest.title}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid md:grid-cols-3 gap-6 text-center">
                  <div>
                    <div className="text-3xl font-bold text-primary">{currentAttempt.score}%</div>
                    <p className="text-muted-foreground">Final Score</p>
                  </div>
                  <div>
                    <div className="text-3xl font-bold text-accent">
                      {selectedAnswers.filter((answer, index) => 
                        Number(answer) === Number(resultQuestions[index].correctAnswer)
                      ).length}/{currentTest.questions.length}
                    </div>
                    <p className="text-muted-foreground">Correct Answers</p>
                  </div>
                  <div>
                    <div className="text-3xl font-bold text-education-purple">
                      {formatTime(currentAttempt.timeSpent)}
                    </div>
                    <p className="text-muted-foreground">Time Spent</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Detailed Review</CardTitle>
                <CardDescription>Review your answers and explanations</CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {resultQuestions.map((question, index) => {
                  const userAnswer = selectedAnswers[index];
                  const isCorrect = isAnswerCorrect(userAnswer, question.correctAnswer);
                  const answered = isAnswered(userAnswer);
      const originalIndex = questionOrder[index] ?? index;
      const qTime = normalizeQuestionTime((currentAttempt.questionTimes || [])[originalIndex] ?? 0);

                  
                  return (
                    <div key={question.id} className="border rounded-lg p-4">
                      <div className="flex items-start space-x-3 mb-3">
                        <div className={`w-6 h-6 rounded-full flex items-center justify-center ${
                          isCorrect ? 'bg-success text-success-foreground' : 'bg-destructive text-destructive-foreground'
                        }`}>
                          {isCorrect ? <CheckCircle className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
                        </div>
                        <div className="flex-1">
                          <h3 className="font-semibold mb-2">
                            {index + 1}. <RichTextDisplay content={question.question} />
                          </h3>
                          
                          <div className="grid gap-2 mb-3">
                            {question.options.map((option, optIndex) => (
                              <div
                                key={optIndex}
                                className={`p-2 rounded border ${
                                    Number(question.correctAnswer) === optIndex
                                      ? 'bg-success/10 border-success'
                                      : Number(userAnswer) === optIndex && !isCorrect
                                      ? 'bg-destructive/10 border-destructive'
                                      : 'bg-muted'
                                  }`}
                              >
                                <span className="font-semibold mr-2">
                                  {String.fromCharCode(65 + optIndex)}.
                                </span>
                                <RichTextDisplay content={option} />
                                {Number(question.correctAnswer) === optIndex && (
                                  <Badge variant="default" className="ml-2">Correct</Badge>
                                )}
                                {Number(userAnswer) === optIndex && Number(userAnswer) !== Number(question.correctAnswer) && (
                                  <Badge variant="destructive" className="ml-2">Your Answer</Badge>
                                )}
                              </div>
                            ))}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 mb-3 text-xs">
                            <Badge variant="secondary" className="gap-1">
                              <Clock className="h-3 w-3" /> Time to solve: {formatTime(qTime)}
                            </Badge>
                            <Badge variant={isCorrect && answered ? "default" : "outline"}>
                              {getQuestionRemark(isCorrect, qTime, answered)}
                            </Badge>
                          </div>

                          <div className="bg-muted/50 p-3 rounded">
                            <p className="text-sm font-medium mb-1">Explanation:</p>
                            <RichTextDisplay content={question.explanation} className="text-sm" />
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
            </div>

            <Button 
              onClick={() => {
                setCurrentTest(null);
                setShowResults(false);
              }}
              className="w-full mt-6"
            >
              Back to Dashboard
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!student) {
    return (
      <div className="container mx-auto px-4 py-8">
        <div className="max-w-2xl mx-auto text-center space-y-6">
          <div className="w-16 h-16 bg-muted rounded-full flex items-center justify-center mx-auto">
            <User className="h-8 w-8 text-muted-foreground" />
          </div>
          <div>
            <h1 className="text-2xl font-bold mb-2">Welcome to Student Portal</h1>
            <p className="text-muted-foreground">
              Your student profile is being set up. Contact your teacher to be added to a class.
            </p>
          </div>
          
          {/* Show available public tests even without student profile */}
          <Card className="text-left">
            <CardHeader>
              <CardTitle className="flex items-center space-x-2">
                <Target className="h-5 w-5" />
                <span>Available Demo Tests</span>
              </CardTitle>
              <CardDescription>
                Practice with these sample tests while your profile is being set up
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                {tests.length === 0 ? (
                  <div className="text-center py-8">
                    <BookOpen className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
                    <p className="text-muted-foreground">No tests available at the moment</p>
                    <p className="text-sm text-muted-foreground mt-2">
                      Your teacher will add tests soon. Check back later!
                    </p>
                  </div>
                ) : (
                  tests.slice(0, 3).map((test) => (
                    <div key={test.id} className="border rounded-lg p-4">
                      <div className="flex items-center justify-between mb-2">
                        <h3 className="font-semibold">{test.title}</h3>
                        <Badge variant="secondary">Demo</Badge>
                      </div>
                      
                      <p className="text-sm text-muted-foreground mb-2">
                        Class: {getTestClassName(test.chapterId)} • Subject: {getCourseName(test.chapterId)} • Chapter: {getChapterName(test.chapterId)}
                      </p>
                      
                      <div className="flex items-center justify-between">
                        <div className="flex items-center space-x-4 text-sm">
                          <div className="flex items-center space-x-1">
                            <Clock className="h-4 w-4" />
                            <span>{test.duration} minutes</span>
                          </div>
                          <div className="flex items-center space-x-1">
                            <BookOpen className="h-4 w-4" />
                            <span>{test.questions.length} questions</span>
                          </div>
                        </div>
                        
                        {!isTestAvailable(test) ? (
                          <Button size="sm" disabled>
                            <Calendar className="h-4 w-4 mr-2" />
                            {format(new Date(test.scheduledDate!), "dd MMM")}{test.scheduledTime ? ` at ${test.scheduledTime.slice(0, 5)}` : ''}
                          </Button>
                        ) : (
                          renderStartButton(test, "Start Test")
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </CardContent>
          </Card>
          
        </div>
      </div>
    );
  }


  const enrolledClasses = classes.filter(c => enrolledClassIds.includes(c.id));
  const titleClass = selectedClassId === 'all' ? enrolledClasses[0] : enrolledClasses.find((item) => item.id === selectedClassId);
  const portalTitle = titleClass ? portalTitlesByTeacher[titleClass.teacherId] || "Skyview Test Pro" : "Skyview Test Pro";
  const upgradeClasses = enrolledClasses
    .filter(c => studentTiers[c.id] !== 'pro')
    .filter(c => selectedClassId === 'all' || c.id === selectedClassId);

  return (
    <SidebarProvider defaultOpen={false} style={{ "--sidebar-width": "20rem" } as React.CSSProperties}>
      <div className="flex w-full min-h-screen">
        <Sidebar collapsible="icon">
          <SidebarHeader className="gap-2">
            <div className="flex items-center gap-2 px-1">
              <div className="h-8 w-8 shrink-0 rounded-lg bg-primary/10 flex items-center justify-center">
                <GraduationCap className="h-5 w-5 text-primary" />
              </div>
              <div className="min-w-0 group-data-[collapsible=icon]:hidden">
                <p className="font-bold text-sm truncate">{portalTitle}</p>
                <p className="text-[11px] text-muted-foreground truncate">Advanced Mock Testing Platform</p>
              </div>
            </div>
            <CollapseToggle />
          </SidebarHeader>

          <SidebarContent className="gap-0">
            <SidebarGroup>
              <SidebarGroupLabel>Menu</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton tooltip="Dashboard" onClick={() => navigate('/student')}>
                      <Target />
                      <span>Dashboard</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  <SidebarMenuItem>
                    <SidebarMenuButton tooltip="Notifications" onClick={() => navigate('/notifications')}>
                      <Bell />
                      <span>Notifications</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  <SidebarMenuItem>
                    <SidebarMenuButton tooltip="My Profile" onClick={() => navigate('/profile')}>
                      <User />
                      <span>My Profile</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      tooltip="Learning Plan"
                      onClick={() => document.getElementById('learning-plan')?.scrollIntoView({ behavior: 'smooth' })}
                    >
                      <GraduationCap />
                      <span>Learning Plan</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      tooltip="Test History"
                      onClick={() => document.getElementById('test-history')?.scrollIntoView({ behavior: 'smooth' })}
                    >
                      <History />
                      <span>Test History ({attempts.length})</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      tooltip="Leaderboard"
                      onClick={() => document.getElementById('leaderboard')?.scrollIntoView({ behavior: 'smooth' })}
                    >
                      <Trophy />
                      <span>Leaderboard</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      tooltip="Ask a Doubt"
                      onClick={() => document.getElementById('doubt-chat')?.scrollIntoView({ behavior: 'smooth' })}
                    >
                      <MessageCircle />
                      <span>Ask a Doubt</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  <SidebarMenuItem>
                    <SidebarMenuButton tooltip="Refresh" onClick={() => window.location.reload()}>
                      <RefreshCw />
                      <span>Refresh Data</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>

            <SidebarGroup className="group-data-[collapsible=icon]:hidden">
              <SidebarGroupLabel className="flex items-center gap-2">
                <GraduationCap className="h-4 w-4" />
                My Classes
              </SidebarGroupLabel>
              <SidebarGroupContent className="px-2 pb-2">
                {enrolledClasses.length > 0 ? (
                  <Select value={selectedClassId} onValueChange={setSelectedClassId}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select a class" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Classes</SelectItem>
                      {enrolledClasses.map(cls => (
                        <SelectItem key={cls.id} value={cls.id}>{cls.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <p className="text-sm text-muted-foreground">No classes enrolled yet</p>
                )}
              </SidebarGroupContent>
            </SidebarGroup>

            <SidebarGroup className="group-data-[collapsible=icon]:hidden">
              <SidebarGroupLabel>Join Another Class</SidebarGroupLabel>
              <SidebarGroupContent className="px-2 pb-2">
                <JoinClassCard
                  studentId={student.id}
                  studentName={student.name}
                  studentEmail={student.email}
                  onClassJoined={() => window.location.reload()}
                />
              </SidebarGroupContent>
            </SidebarGroup>

            {upgradeClasses.length > 0 && (
              <SidebarGroup className="group-data-[collapsible=icon]:hidden">
                <SidebarGroupLabel className="flex items-center gap-2">
                  <Crown className="h-4 w-4" />
                  Upgrade to Pro
                </SidebarGroupLabel>
                <SidebarGroupContent className="px-2 pb-2 space-y-3">
                  {upgradeClasses.map(c => (
                    <UpgradeBanner
                      key={`upg-${c.id}`}
                      studentId={studentIdByClass[c.id] || student.id}
                      classId={c.id}
                      className={c.name}
                    />
                  ))}
                </SidebarGroupContent>
              </SidebarGroup>
            )}
          </SidebarContent>

          <SidebarFooter>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton tooltip="Sign Out" onClick={handleLogout}>
                  <LogOut />
                  <span>Sign Out</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarFooter>
        </Sidebar>

        <div className="flex-1 min-w-0">
          <div className="container mx-auto px-4 py-8">
            <div className="mb-8 flex items-start gap-3">
              <CollapseToggle className="mt-1" />

              <div>
                <h1 className="text-3xl font-bold mb-2">Student Dashboard</h1>
                <p className="text-muted-foreground">Welcome back, {student.name}!</p>
                <p className="text-sm text-muted-foreground">{student.email}</p>
              </div>
            </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">


          {/* Tests with Tabs */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center space-x-2">
                <Target className="h-5 w-5 text-primary" />
                <span className="bg-primary/10 text-primary px-3 py-1 rounded-md font-bold">Available Tests</span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {contentLoadError ? (
                <div className="py-8 text-center">
                  <AlertCircle className="mx-auto mb-3 h-8 w-8 text-destructive" />
                  <p className="font-medium">Tests could not be loaded</p>
                  <p className="mt-1 text-sm text-muted-foreground">Please retry after the database connection issue is resolved.</p>
                  <Button className="mt-4" variant="outline" onClick={() => setDataRevision((revision) => revision + 1)}>
                    <RefreshCw className="mr-2 h-4 w-4" /> Retry
                  </Button>
                </div>
              ) : <Tabs defaultValue={initialTestTab}>
                <TabsList className="w-full grid" style={{ gridTemplateColumns: `repeat(${[showUnfinishedTab, showNewTab, showProTab, showScheduledTab, showCompletedTab].filter(Boolean).length}, minmax(0, 1fr))` }}>
                  {showUnfinishedTab && <TabsTrigger value="unfinished" className="text-amber-800 data-[state=active]:text-amber-900">
                    <Clock className="h-3 w-3 mr-1" />Unfinished ({unfinishedAttempts.length})
                  </TabsTrigger>}
                  {showNewTab && <TabsTrigger value="free">New ({freeTests.length})</TabsTrigger>}
                  {showProTab && <TabsTrigger value="pro">
                    <Crown className="h-3 w-3 mr-1" />
                    Pro ({proTests.length})
                  </TabsTrigger>}
                  {showScheduledTab && <TabsTrigger value="scheduled">
                    <Calendar className="h-3 w-3 mr-1" />
                    Scheduled ({scheduledTests.length})
                  </TabsTrigger>}
                  {showCompletedTab && <TabsTrigger value="completed">
                    <CheckCircle className="h-3 w-3 mr-1" />
                    Done ({completedTests.length})
                  </TabsTrigger>}
                </TabsList>

                {showUnfinishedTab && <TabsContent value="unfinished" className="space-y-4 mt-4">
                  <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
                    Your saved exam is here. Choose <strong>Resume</strong> to continue from your last saved question and timer. Finish an unfinished exam before starting another one.
                  </div>
                  {unfinishedAttempts.map((attempt) => {
                    const test = tests.find((item) => item.id === attempt.testId);
                    const total = test?.questions.length || 0;
                    const answered = attempt.answers.filter(isAnswered).length;
                    const remaining = attempt.remainingSeconds ?? Math.max(0, (test?.duration || 0) * 60 - attempt.timeSpent);
                    const currentQuestion = Math.min((attempt.currentQuestionIndex || 0) + 1, Math.max(total, 1));
                    return (
                      <div key={attempt.id} className="rounded-lg border border-amber-200 bg-card p-4 shadow-sm">
                        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                          <div className="min-w-0 flex-1 space-y-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="font-semibold">{test?.title || "Unfinished exam"}</h3>
                              <Badge className="border-amber-300 bg-amber-100 text-amber-900 hover:bg-amber-100">Saved · In progress</Badge>
                            </div>
                            {test && <p className="text-sm text-muted-foreground">{getTestClassName(test.chapterId)} · {getCourseName(test.chapterId)} · {getChapterName(test.chapterId)}</p>}
                            <p className="text-sm">Answered {answered} of {total} · Question {currentQuestion} of {total} · {formatTime(remaining)} left</p>
                            <Progress value={total ? (answered / total) * 100 : 0} className="h-2" />
                            {attempt.lastSeenAt && <p className="text-xs text-muted-foreground">Last saved {format(attempt.lastSeenAt, "PPp")}</p>}
                          </div>
                          {test ? renderStartButton(test, "Resume") : <p className="text-sm text-muted-foreground">This test is no longer available. Please contact your teacher.</p>}
                        </div>
                      </div>
                    );
                  })}
                </TabsContent>}

                {showNewTab && <TabsContent value="free" className="space-y-4 mt-4">
                  {freeTests.length === 0 ? (
                    <p className="text-muted-foreground text-center py-8">No new tests available</p>
                  ) : (
                    freeTests.map((test) => {
                      const hasAttempted = attempts.some(a => a.testId === test.id);
                      const lastAttempt = attempts.find(a => a.testId === test.id);
                      return (
                        <div key={test.id} className="border rounded-lg p-4">
                          <div className="flex items-center justify-between mb-2">
                            <h3 className="font-semibold">{test.title}</h3>
                            <Badge variant={hasAttempted ? "default" : "secondary"}>
                              {hasAttempted ? "Completed" : "Pending"}
                            </Badge>
                          </div>
                          <p className="text-sm text-muted-foreground mb-2">
                            Class: {getTestClassName(test.chapterId)} • Subject: {getCourseName(test.chapterId)} • Chapter: {getChapterName(test.chapterId)}
                          </p>
                          <div className="flex items-center justify-between">
                            <div className="flex items-center space-x-4 text-sm">
                              <div className="flex items-center space-x-1"><Clock className="h-4 w-4" /><span>{test.duration} min</span></div>
                              <div className="flex items-center space-x-1"><BookOpen className="h-4 w-4" /><span>{test.questions.length} Q</span></div>
                              {hasAttempted && lastAttempt && (
                                <div className="flex items-center space-x-1 text-primary"><Trophy className="h-4 w-4" /><span>{lastAttempt.score}%</span></div>
                              )}
                            </div>
                            {renderStartButton(test, hasAttempted ? "Retake" : "Start")}
                          </div>
                        </div>
                      );
                    })
                  )}
                </TabsContent>}

                {showProTab && <TabsContent value="pro" className="space-y-4 mt-4">
                  {proTests.length === 0 ? (
                    <p className="text-muted-foreground text-center py-8">No pro tests available</p>
                  ) : (
                    proTests.map((test) => {
                      const hasAttempted = attempts.some(a => a.testId === test.id);
                      const lastAttempt = attempts.find(a => a.testId === test.id);
                      return (
                        <div key={test.id} className={`border rounded-lg p-4 ${!isProStudent ? 'opacity-70 bg-muted/20' : ''}`}>
                          <div className="flex items-center justify-between mb-2">
                            <div className="flex items-center space-x-2">
                              <h3 className="font-semibold">{test.title}</h3>
                              <Badge variant="outline" className="text-warning border-warning/50">
                                <Crown className="h-3 w-3 mr-1" />Pro
                              </Badge>
                            </div>
                            <Badge variant={hasAttempted ? "default" : "secondary"}>
                              {hasAttempted ? "Completed" : "Pending"}
                            </Badge>
                          </div>
                          <p className="text-sm text-muted-foreground mb-2">
                            Class: {getTestClassName(test.chapterId)} • Subject: {getCourseName(test.chapterId)} • Chapter: {getChapterName(test.chapterId)}
                          </p>
                          <div className="flex items-center justify-between">
                            <div className="flex items-center space-x-4 text-sm">
                              <div className="flex items-center space-x-1"><Clock className="h-4 w-4" /><span>{test.duration} min</span></div>
                              <div className="flex items-center space-x-1"><BookOpen className="h-4 w-4" /><span>{test.questions.length} Q</span></div>
                              {hasAttempted && lastAttempt && (
                                <div className="flex items-center space-x-1 text-primary"><Trophy className="h-4 w-4" /><span>{lastAttempt.score}%</span></div>
                              )}
                            </div>
                            {!isProStudent ? (
                              <Button size="sm" variant="outline" disabled><Lock className="h-4 w-4 mr-2" />Pro Only</Button>
                            ) : (
                              renderStartButton(test, hasAttempted ? "Retake" : "Start")
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </TabsContent>}

                {showScheduledTab && <TabsContent value="scheduled" className="space-y-4 mt-4">
                  {scheduledTests.length === 0 ? (
                    <p className="text-muted-foreground text-center py-8">No scheduled tests</p>
                  ) : (
                    scheduledTests.map((test) => {
                      const available = isTestAvailable(test);
                      const isLocked = test.isPro && !isProStudent;
                      const countdown = getCountdown(test);
                      return (
                        <div key={test.id} className={`border rounded-lg p-4 ${!available ? 'bg-muted/30' : ''}`}>
                          <div className="flex items-center justify-between mb-2">
                            <div className="flex items-center space-x-2">
                              <h3 className="font-semibold">{test.title}</h3>
                              {test.isPro && (
                                <Badge variant="outline" className="text-warning border-warning/50">
                                  <Crown className="h-3 w-3 mr-1" />Pro
                                </Badge>
                              )}
                            </div>
                            <Badge variant={available ? "default" : "outline"}>
                              <Calendar className="h-3 w-3 mr-1" />{available ? "Live Now" : "Scheduled"}
                            </Badge>
                          </div>
                          <p className="text-sm text-muted-foreground mb-2">
                            Class: {getTestClassName(test.chapterId)} • Subject: {getCourseName(test.chapterId)} • Chapter: {getChapterName(test.chapterId)}
                          </p>
                          {!available && countdown && (
                            <div className="flex items-center space-x-2 mb-3 p-2 rounded-md bg-primary/5 border border-primary/20">
                              <Clock className="h-4 w-4 text-primary" />
                              <span className="text-sm font-mono font-medium text-primary">Starts in {countdown}</span>
                            </div>
                          )}
                          <div className="flex items-center justify-between">
                            <div className="flex items-center space-x-4 text-sm">
                              <div className="flex items-center space-x-1"><Clock className="h-4 w-4" /><span>{test.duration} min</span></div>
                              <div className="flex items-center space-x-1"><BookOpen className="h-4 w-4" /><span>{test.questions.length} Q</span></div>
                              {test.scheduledDate && (
                                <div className="flex items-center space-x-1 text-muted-foreground">
                                  <Calendar className="h-4 w-4" />
                                  <span>{format(new Date(test.scheduledDate), "dd MMM")}{test.scheduledTime ? ` at ${test.scheduledTime.slice(0, 5)}` : ''}</span>
                                </div>
                              )}
                            </div>
                            {!available ? (
                              <Button size="sm" disabled>
                                <Lock className="h-4 w-4 mr-2" />Wait
                              </Button>
                            ) : isLocked ? (
                              <Button size="sm" variant="outline" disabled><Lock className="h-4 w-4 mr-2" />Pro Only</Button>
                            ) : (
                              renderStartButton(test, "Start")
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </TabsContent>}

                {showCompletedTab && <TabsContent value="completed" className="space-y-4 mt-4">
                  {completedTests.length === 0 ? (
                    <p className="text-muted-foreground text-center py-8">No completed tests yet</p>
                  ) : (
                    completedTests.map((test) => {
                      const lastAttempt = attempts.find(a => a.testId === test.id);
                      return (
                        <div key={test.id} className="border rounded-lg p-4">
                          <div className="flex items-center justify-between mb-2">
                            <div className="flex items-center space-x-2">
                              <h3 className="font-semibold">{test.title}</h3>
                              {test.isPro && (
                                <Badge variant="outline" className="text-warning border-warning/50">
                                  <Crown className="h-3 w-3 mr-1" />Pro
                                </Badge>
                              )}
                            </div>
                            <Badge variant="default">
                              <CheckCircle className="h-3 w-3 mr-1" />Completed
                            </Badge>
                          </div>
                          <p className="text-sm text-muted-foreground mb-2">
                            Class: {getTestClassName(test.chapterId)} • Subject: {getCourseName(test.chapterId)} • Chapter: {getChapterName(test.chapterId)}
                          </p>
                          <div className="flex items-center justify-between">
                            <div className="flex items-center space-x-4 text-sm">
                              <div className="flex items-center space-x-1"><Clock className="h-4 w-4" /><span>{test.duration} min</span></div>
                              <div className="flex items-center space-x-1"><BookOpen className="h-4 w-4" /><span>{test.questions.length} Q</span></div>
                              {lastAttempt && (
                                <div className="flex items-center space-x-1 text-primary"><Trophy className="h-4 w-4" /><span>{lastAttempt.score}%</span></div>
                              )}
                            </div>
                            <div className="flex items-center space-x-2">
                              {lastAttempt && (
                                <Button size="sm" variant="outline" onClick={() => setViewingAnswerSheet({ attempt: lastAttempt, test })}>
                                  <FileText className="h-4 w-4 mr-2" />Answer Sheet
                                </Button>
                              )}
                              {renderStartButton(test, "Retake")}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </TabsContent>}
              </Tabs>}
            </CardContent>
          </Card>

          {/* Previous Year Question Papers */}
          <QuestionPaperDownload enrolledClassIds={enrolledClassIds} selectedClassId={selectedClassId} classes={classes} />

          <LearningPlan tests={readyTests} attempts={attempts} onPractice={handleStartTest} />
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center space-x-2">
                <User className="h-5 w-5" />
                <span>Profile</span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-medium">Classes:</span>
                  <div className="flex flex-wrap gap-1">
                    {classes.filter(c => enrolledClassIds.includes(c.id)).map(cls => (
                      <Badge key={cls.id} variant="default">{cls.name}</Badge>
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-medium">Enrolled:</span>
                  <span className="text-sm text-muted-foreground">
                    {student.enrolledAt.toLocaleDateString()}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Progress Overview</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                {courses.filter(course => enrolledClassIds.includes(course.classId)).map((course) => (
                  <div key={course.id} className="space-y-2">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium">{course.name}</span>
                      <span>{Math.round(getCourseProgress(course.id))}%</span>
                    </div>
                    <Progress value={getCourseProgress(course.id)} className="h-2" />
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Sparkles className="h-5 w-5 text-primary" /> Talent Search Rules</CardTitle>
              <CardDescription>Your teacher uses these rules to understand learning potential. This is not an IQ score.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex justify-between gap-3"><span>Accuracy</span><span className="font-medium">35%</span></div>
              <div className="flex justify-between gap-3"><span>Attempt rate</span><span className="font-medium">15%</span></div>
              <div className="flex justify-between gap-3"><span>Solving speed</span><span className="font-medium">15%</span></div>
              <div className="flex justify-between gap-3"><span>Consistency</span><span className="font-medium">15%</span></div>
              <div className="flex justify-between gap-3"><span>Improvement trend</span><span className="font-medium">10%</span></div>
              <div className="flex justify-between gap-3"><span>Quick, correct answers</span><span className="font-medium">10%</span></div>
              <p className="border-t pt-3 text-xs text-muted-foreground">Complete at least two tests for a more reliable profile. Your teacher should compare relevant class and subject groups. This supports guidance and enrichment—it does not define your ability.</p>
            </CardContent>
          </Card>

          {/* Class Leaderboard */}
          <div id="leaderboard" />
          {classes.filter(c => enrolledClassIds.includes(c.id)).length > 0 && (
            <ClassLeaderboard
              classes={classes.filter(c => enrolledClassIds.includes(c.id))}
              currentStudentEmail={student.email}
              defaultClassId={selectedClassId !== 'all' ? selectedClassId : undefined}
            />
          )}

          {/* Published Test Marks Lists */}
          {classes.filter(c => enrolledClassIds.includes(c.id)).length > 0 && (
            <TestResults
              classes={classes.filter(c => enrolledClassIds.includes(c.id))}
              mode="student"
              currentStudentEmail={student.email}
            />
          )}

          {/* Doubt Clearing Section */}
          <div id="doubt-chat" />
          <StudentDoubtChat
            studentIds={allStudentIds}
            enrolledClassIds={enrolledClassIds}
            classes={classes}
          />


          {attempts.length > 0 && (
            <Card id="test-history">
              <CardHeader>
                <CardTitle>Test History ({attempts.filter((attempt) => attempt.status === 'completed').length})</CardTitle>
                <CardDescription className="text-xs">Click to view answer sheet</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {[...completedAttempts]
                    .sort((a, b) => b.completedAt.getTime() - a.completedAt.getTime())
                    .slice(0, showAllTestHistory ? undefined : 5)
                    .map((attempt) => {
                    const test = tests.find(t => t.id === attempt.testId);
                    return (
                      <button
                        key={attempt.id}
                        className="w-full flex items-center justify-between p-3 border rounded-lg hover:bg-muted/50 transition-colors cursor-pointer text-left"
                        onClick={() => {
                          if (test) {
                            setViewingAnswerSheet({ attempt, test });
                          } else {
                            toast.error('Test data not found');
                          }
                        }}
                      >
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-sm truncate">{test?.title || "Unknown Test"}</p>
                          <p className="text-xs text-muted-foreground">
                            {format(attempt.completedAt, "PPp")}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 ml-2">
                          <Badge 
                            variant={attempt.score >= 80 ? "default" : attempt.score >= 60 ? "secondary" : "destructive"}
                          >
                            {attempt.score}%
                          </Badge>
                          <FileText className="h-4 w-4 text-muted-foreground" />
                        </div>
                      </button>
                    );
                    })}
                </div>
                {completedAttempts.length > 5 && (
                  <Button
                    className="mt-3 w-full"
                    variant="outline"
                    onClick={() => setShowAllTestHistory((showAll) => !showAll)}
                  >
                    {showAllTestHistory ? "Show recent 5" : `Show all ${completedAttempts.length}`}
                  </Button>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
          </div>
        </div>
      </div>
    </SidebarProvider>
  );

};
