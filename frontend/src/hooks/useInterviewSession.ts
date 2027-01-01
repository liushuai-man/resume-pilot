import { useCallback, useEffect, useState } from 'react';
import { notifications } from '@mantine/notifications';
import { interviewApi, type Answer, type InterviewResult, type Question, type StartInterviewResponse } from '@/api/interview.api';
import { getApiErrorMessage } from '@/utils/api-error';

const ACTIVE_SESSION_KEY = 'resume-pilot:active-interview-session';

export function useInterviewSession(isGuest = false, userId?: string, requestedResumeId?: string, requestedJobProfileId?: string) {
  const storageKey = userId && !isGuest ? `${ACTIVE_SESSION_KEY}:${encodeURIComponent(userId)}` : null;
  const [context, setContext] = useState<StartInterviewResponse['context'] | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [currentQuestion, setCurrentQuestion] = useState<Question | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [currentAnswer, setCurrentAnswer] = useState('');
  const [interviewResult, setInterviewResult] = useState<InterviewResult | null>(null);
  const [isFinished, setIsFinished] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [pendingSubmission, setPendingSubmission] = useState<{ id: string; questionId: string; answer: string } | null>(null);
  const [nextQuestionFailed, setNextQuestionFailed] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [restoreError, setRestoreError] = useState('');
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [sessionResumeId, setSessionResumeId] = useState<string | null>(null);
  const [maxQuestions, setMaxQuestions] = useState(5);
  const [minQuestions, setMinQuestions] = useState(5);
  const [questionCountMode, setQuestionCountMode] = useState<'fixed' | 'adaptive'>('adaptive');
  const [streamStage, setStreamStage] = useState<string | null>(null);

  useEffect(() => {
    if (!storageKey) { setRestoring(false); return; }
    let active = true;
    setRestoring(true);
    setRestoreError('');
    const storedSessionId = localStorage.getItem(storageKey);
    if (!storedSessionId) { setRestoring(false); return; }
    interviewApi.getActiveSession(storedSessionId).then((session) => {
      if (!active || (requestedResumeId && requestedResumeId !== session.resumeId)) return;
      if (requestedJobProfileId && session.context.jobProfile?.id !== requestedJobProfileId) return;
      setSessionId(session.sessionId); setQuestions(session.questions); setAnswers(session.answers);
      setContext(session.context);
      setCurrentQuestion(session.currentQuestion); setIsFinished(session.isFinished);
      setNextQuestionFailed(session.nextQuestionPending);
      setSessionResumeId(session.resumeId); setMaxQuestions(session.maxQuestions); setMinQuestions(session.minQuestions);
      setQuestionCountMode(session.questionCountMode);
    }).catch((cause: { statusCode?: number; response?: { status?: number } }) => {
      if (!active) return;
      const status = cause?.statusCode ?? cause?.response?.status;
      if (status === 404 || status === 410) {
        if (localStorage.getItem(storageKey) === storedSessionId) localStorage.removeItem(storageKey);
        return;
      }
      setRestoreError('暂时无法恢复上次面试，原场次已保留。请重试。');
    })
      .finally(() => { if (active) setRestoring(false); });
    return () => { active = false; };
  }, [storageKey, requestedResumeId, requestedJobProfileId, restoreAttempt]);

  const finish = useCallback(async (activeSessionId = sessionId) => {
    if (isGuest || !activeSessionId) return;
    setFinishing(true);
    try {
      let result: InterviewResult | null = null;
      try {
        await interviewApi.streamOperation({ operation: 'finish', sessionId: activeSessionId }, (event) => {
          if (event.type === 'stage.changed') setStreamStage((event.data as { stage?: string }).stage || null);
          if (event.type === 'result.committed') result = (event.data as { result?: InterviewResult }).result || null;
        });
      } catch {
        result = null;
      }
      result = result || await interviewApi.finishInterview(activeSessionId);
      setInterviewResult(result); setIsFinished(true);
      if (storageKey && localStorage.getItem(storageKey) === activeSessionId) localStorage.removeItem(storageKey);
      notifications.show(result.status === 'failed'
        ? { title: '报告生成失败', message: '完整问答已保存，可在面试记录中重试', color: 'red' }
        : { title: '完成', message: '面试已完成，查看报告', color: 'green' });
    } catch (error) {
      notifications.show({ title: '完成面试失败', message: getApiErrorMessage(error, '请稍后重试'), color: 'red' });
    } finally { setFinishing(false); setStreamStage(null); }
  }, [isGuest, sessionId, storageKey]);


  const submitAnswer = useCallback(async () => {
    if (isGuest || !currentQuestion || !sessionId || !currentAnswer.trim()) return;
    const answerText = pendingSubmission?.answer || currentAnswer;
    const submission = pendingSubmission?.questionId === currentQuestion.id
      ? pendingSubmission
      : { id: crypto.randomUUID(), questionId: currentQuestion.id, answer: answerText };
    setPendingSubmission(submission);
    setSubmitting(true); setIsThinking(true);
    try {
      const result = await interviewApi.submitAnswer(sessionId, submission.answer, submission.id);
      setAnswers((items) => items.some((item) => item.submissionId === submission.id)
        ? items : [...items, { questionId: result.questionId, content: submission.answer, submissionId: submission.id }]);
      setCurrentAnswer(''); setPendingSubmission(null);
      if (result.isFinished) await finish(sessionId);
      else try {
        let nextQuestion: Question | null = null;
        try {
          await interviewApi.streamOperation({ operation: 'next_question', sessionId }, (event) => {
            if (event.type === 'stage.changed') setStreamStage((event.data as { stage?: string }).stage || null);
            if (event.type === 'result.committed') nextQuestion = (event.data as { question?: Question | null }).question || null;
          });
        } catch {
          nextQuestion = null;
        }
        nextQuestion = nextQuestion || await interviewApi.getNextQuestion(sessionId);
        const committedQuestion = nextQuestion;
        if (committedQuestion) {
          setCurrentQuestion(committedQuestion);
          setQuestions((items) => items.some((item) => item.id === committedQuestion.id) ? items : [...items, committedQuestion]);
          setNextQuestionFailed(false);
        }
      } catch (error) {
        setNextQuestionFailed(true);
        notifications.show({ title: '下一题生成失败', message: getApiErrorMessage(error, '回答已经保存，可单独重试生成下一题'), color: 'red' });
      }
    } catch (error) {
      setCurrentAnswer(submission.answer);
      notifications.show({ title: '回答保存失败', message: getApiErrorMessage(error, '草稿已保留，请重新提交'), color: 'red' });
    } finally { setSubmitting(false); setIsThinking(false); setStreamStage(null); }
  }, [answers, currentAnswer, currentQuestion, finish, isGuest, maxQuestions, minQuestions, pendingSubmission, questionCountMode, questions, sessionId, sessionResumeId]);

  const retryNextQuestion = useCallback(async () => {
    if (!sessionId) return;
    if (isGuest) { setNextQuestionFailed(false); return; }
    setIsThinking(true);
    try {
      const nextQuestion = await interviewApi.getNextQuestion(sessionId);
      if (nextQuestion) {
        setCurrentQuestion(nextQuestion);
        setQuestions((items) => items.some((item) => item.id === nextQuestion.id) ? items : [...items, nextQuestion]);
        setNextQuestionFailed(false);
      }
    } catch (error) {
      notifications.show({ title: '仍未生成下一题', message: getApiErrorMessage(error, '已保存回答不会丢失，请稍后再试'), color: 'red' });
    } finally { setIsThinking(false); }
  }, [isGuest, sessionId]);

  const retryReport = useCallback(async () => {
    if (!interviewResult?.id) return;
    if (isGuest) return;
    setFinishing(true);
    try {
      const result = interviewResult.failed_node && interviewResult.evaluation_input_hash
        ? await interviewApi.retryInterviewNode(interviewResult.id, interviewResult.failed_node, interviewResult.evaluation_input_hash)
        : await interviewApi.retryInterviewReport(interviewResult.id);
      setInterviewResult(result);
      if (result.status === 'failed') throw new Error(result.error_message || '报告生成失败');
      notifications.show({ title: '报告已生成', message: '批量评价已完成', color: 'green' });
    } catch (error) {
      notifications.show({ title: '重试失败', message: getApiErrorMessage(error, '完整问答仍已安全保存，请稍后重试'), color: 'red' });
    } finally { setFinishing(false); }
  }, [interviewResult, isGuest]);

  const restart = useCallback(() => {
    setSessionId(null); setCurrentQuestion(null); setQuestions([]); setAnswers([]); setCurrentAnswer('');
    setIsFinished(false); setInterviewResult(null); setPendingSubmission(null); setNextQuestionFailed(false); setSessionResumeId(null);
    setContext(null);
    if (storageKey && localStorage.getItem(storageKey) === sessionId) localStorage.removeItem(storageKey);
  }, [sessionId, storageKey]);

  return { sessionId, context, currentQuestion, questions, answers, currentAnswer, setCurrentAnswer, interviewResult,
    isFinished, submitting, finishing, isThinking, restoring, restoreError, retryRestore: () => setRestoreAttempt((value) => value + 1), sessionResumeId, maxQuestions, minQuestions, questionCountMode,
    streamStage, answerSaveFailed: Boolean(pendingSubmission), nextQuestionFailed,
    submitAnswer, retryNextQuestion, finish, retryReport, restart };
}
