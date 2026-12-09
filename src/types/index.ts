export interface Class {
  id: string;
  name: string;
  description: string;
  teacherId: string;
  createdAt: Date;
  studentCount: number;
  inviteCode: string;
}

export interface Course {
  id: string;
  name: string;
  description: string;
  classId: string;
  chapterCount: number;
  createdAt: Date;
}

export interface Chapter {
  id: string;
  name: string;
  description: string;
  courseId: string;
  testCount: number;
}

export interface Question {
  id: string;
  question: string;
  questionImage?: string;
  /** Optional YouTube lesson/context clip attached to this question. */
  videoUrl?: string;
  /** Optional uploaded or hosted audio clip attached to this question. */
  audioUrl?: string;
  options: string[];
  optionImages?: string[];
  correctAnswer: number;
  explanation: string;
  explanationImage?: string;
  /** Optional teacher-defined lesson-plan / learning-outcome category. */
  lessonPlanCategory?: string;
  /** Teacher-assigned difficulty tag for analytics. */
  difficulty?: 'easy' | 'medium' | 'hard';
}

export interface Test {
  id: string;
  title: string;
  duration: number;
  chapterId: string;
  questions: Question[];
  createdAt: Date;
  scheduledDate?: Date;
  scheduledTime?: string;
  isScheduled: boolean;
  isPro: boolean;
  isVisible?: boolean;
  isLocked?: boolean;
  closeAfterSchedule?: boolean;
  singleAttempt?: boolean;
  negativeMarking?: number;
  /** Track tab switches / fullscreen exits during the exam. */
  enableProctoring?: boolean;
  /** Students may retake this test in practice mode. */
  allowPractice?: boolean;
  shuffleQuestions?: boolean;
  shuffleOptions?: boolean;
  proctoringWarningLimit?: number;
  proctoringAutoSubmit?: boolean;
}

export interface StudentEnrollment {
  id: string;
  studentId: string;
  classId: string;
  tier: 'free' | 'pro';
  enrolledAt: Date;
}

export interface Student {
  id: string;
  name: string;
  email: string;
  classId: string;
  enrolledAt: Date;
}

export interface TestAttempt {
  id: string;
  testId: string;
  studentId: string;
  answers: number[];
  score: number;
  completedAt: Date;
  timeSpent: number;
  questionTimes?: number[];
  mediaPlayCounts?: Record<string, number[][]>;
  status?: 'completed' | 'unfinished' | 'in_progress';
  remainingSeconds?: number;
  currentQuestionIndex?: number;
  lastSeenAt?: Date;
  questionOrder?: number[];
  optionOrder?: number[][];
  proctoring?: { tab_switches?: number; fullscreen_exits?: number; events?: { type: string; at: string }[] };
}

export interface Teacher {
  id: string;
  name: string;
  email: string;
  classes: string[];
}
