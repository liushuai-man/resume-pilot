import type { JobProfile } from '@/types/job';

export default function ProfileSummary({ profile }: { profile: JobProfile }) {
  const groups = [
    ['岗位职责', profile.responsibilities],
    ['必备能力', profile.requiredSkills],
    ['加分项', profile.preferredSkills],
  ] as const;
  return (
    <div className="space-y-6 break-words">
      <div className="space-y-3">
        <p className="text-sm text-muted">{[profile.jobTitle, profile.seniority, profile.industry].filter(Boolean).join(' · ')}</p>
        <div className="flex flex-wrap gap-2">
          {profile.keywords.map(word => <span key={word} className="max-w-full rounded-md bg-brand-soft px-2.5 py-1 text-sm text-brand">{word}</span>)}
        </div>
      </div>
      {groups.map(([title, items]) => items.length > 0 && (
        <section key={title}>
          <h3 className="mb-2 font-semibold">{title}</h3>
          <ul className="divide-y divide-border">
            {items.map((item, index) => (
              <li className="py-3" key={index}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-sm font-medium">{item.name}</span>
                  <small className="text-muted">置信度 {Math.round(item.confidence * 100)}%</small>
                </div>
                <blockquote className="mt-2 border-l-2 border-border pl-3 text-sm leading-6 text-muted">{item.evidence}</blockquote>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
