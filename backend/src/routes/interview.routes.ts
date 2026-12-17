import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  startInterviewHandler,
  submitAnswerHandler,
  finishInterviewHandler,
  getInterviewResultsHandler,
  getInterviewResultHandler,
  deleteInterviewResultHandler,
  getNextQuestionHandler,
  retryInterviewReportHandler,
  retryInterviewNodeHandler,
  getActiveInterviewSessionHandler,
} from '../controllers/interview.controllers';
import { interviewStreamHandler } from '../controllers/interview-stream.controllers';
import { authMiddleware } from '../middlewares/auth.middleware';
import { runHandler } from '../controllers/interview-run.controllers';

const router: Router = Router();

const interviewRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 80,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => (req as any).user?.id || 'anonymous',
  message: {
    code: 429,
    message: '面试请求过于频繁，请稍后再试',
    data: null,
  },
});

const v2 = Router();
v2.use(authMiddleware, interviewRateLimit);
v2.get('/capabilities', runHandler('capabilities'));
v2.get('/personas', runHandler('personas'));
v2.post('/personas', runHandler('createPersona'));
v2.patch('/personas/:id', runHandler('updatePersona'));
v2.delete('/personas/:id', runHandler('deletePersona'));
v2.get('/sessions', runHandler('list'));
v2.get('/practice-summaries', runHandler('summaries'));
v2.get('/practice-summaries/:id', runHandler('summary'));
v2.post('/sessions/:id/practice-actions', runHandler('practice'));
v2.get('/sessions/:id', runHandler('detail'));
v2.post('/sessions/:id/pause', runHandler('pause'));
v2.post('/sessions/:id/resume', runHandler('resume'));
v2.post('/start', runHandler('start'));
v2.post('/answer', runHandler('answer'));
v2.post('/next-question', runHandler('next_question'));
v2.post('/finish', runHandler('finish'));
v2.post('/streams', runHandler('streams'));
router.use('/v2', v2);

router.post(
  '/start',
  authMiddleware,
  interviewRateLimit,
  startInterviewHandler
);
router.post('/streams', authMiddleware, interviewRateLimit, interviewStreamHandler);
router.get('/sessions/:id', authMiddleware, getActiveInterviewSessionHandler);
router.post(
  '/answer',
  authMiddleware,
  interviewRateLimit,
  submitAnswerHandler
);
router.post(
  '/next-question',
  authMiddleware,
  interviewRateLimit,
  getNextQuestionHandler
);
router.post(
  '/finish',
  authMiddleware,
  interviewRateLimit,
  finishInterviewHandler
);
router.get('/results', authMiddleware, getInterviewResultsHandler);
router.get('/results/:id', authMiddleware, getInterviewResultHandler);
router.post('/results/:id/retry', authMiddleware, interviewRateLimit, retryInterviewReportHandler);
router.post('/results/:id/retry-node', authMiddleware, interviewRateLimit, retryInterviewNodeHandler);
router.delete('/results/:id', authMiddleware, deleteInterviewResultHandler);

export default router;
