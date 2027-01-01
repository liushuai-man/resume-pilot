import { databaseError } from '../database/schema-error';

export function queueHealth(log: Pick<Console, 'error' | 'info'> = console) {
  const reported = new Set<string>();
  return {
    failure(cause: unknown, stage: '清理' | '领取') {
      const { code, missingSchema } = databaseError(cause);
      if (reported.has(code)) return;
      reported.add(code);
      const hint = missingSchema
        ? '缺表或缺列，请核对根目录 .env 与当前连接，检查迁移 20261218000000_add_job_tasks'
        : '请检查数据库连接及 job_tasks 表权限';
      log.error(`岗位任务队列不可用（job_tasks · ${stage} · ${code}），${hint}。30 秒后自动重试。`);
    },
    recovered() {
      if (reported.size) log.info('岗位任务队列已恢复');
      reported.clear();
    },
  };
}
