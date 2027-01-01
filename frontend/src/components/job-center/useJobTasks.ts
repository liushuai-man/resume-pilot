import { useEffect, useRef, useState } from 'react';
import { jobApi } from '@/api/job.api';
import type { JobTask, TaskInput } from '@/types/job';
import { notification } from '@/components/common/Notification';

export const pending = (task: JobTask) => task.status === 'running' || task.status === 'queued';

export function useJobTasks(enabled: boolean, onComplete: (tasks: JobTask[]) => Promise<void>) {
  const [tasks, setTasks] = useState<JobTask[]>([]);
  const latest = useRef(onComplete);
  latest.current = onComplete;
  const revision = useRef(0);
  const [generation, setGeneration] = useState(0);
  const previous = useRef<JobTask[]>([]);
  previous.current = tasks;

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const version = revision.current;
      let delay = 0;
      try {
        const response = await jobApi.tasks();
        if (stopped || version !== revision.current) return;
        if (response.code !== 200) throw new Error(response.message);
        const next = response.data || [];
        const completed = previous.current.filter(task => task.kind !== 'ocr' && pending(task) && !next.some(item => item.id === task.id));
        if (completed.length) await latest.current(completed);
        if (!stopped && version === revision.current) setTasks(next);
        if (next.some(pending)) delay = 2000;
      } catch {
        if (!stopped) delay = 10000;
      }
      if (!stopped && delay) timer = setTimeout(poll, delay);
    };
    void poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [enabled, generation]);

  const submit = async (input: TaskInput | FormData) => {
    const response = await jobApi.enqueue(input);
    if (response.code !== 200) throw new Error(response.message);
    revision.current++;
    setTasks(items => [response.data, ...items]);
    setGeneration(revision.current);
    return response.data.id;
  };

  const dismiss = async (id: string) => {
    try {
      const response = await jobApi.dismissTask(id);
      if (response.code !== 200) throw new Error(response.message);
      revision.current++;
      setTasks(items => items.filter(item => item.id !== id));
      setGeneration(revision.current);
    } catch { notification.error('移除任务失败，请稍后重试'); }
  };
  return { tasks, submit, dismiss };
}
