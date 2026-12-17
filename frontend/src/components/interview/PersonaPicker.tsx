import { useState } from 'react';
import { Modal, Select, Textarea, TextInput } from '@mantine/core';
import { Check, Copy, Pencil, Plus, Trash2 } from 'lucide-react';
import { runs, styles, type Persona, type PersonaFields } from '@/api/interview-run.api';
import CrudButton from '@/components/common/CrudButton';
import { getApiErrorMessage } from '@/utils/api-error';

interface Props {
  items: Persona[];
  selected: Persona;
  prompt: string;
  detailed: boolean;
  onPrompt: (value: string) => void;
  onSelect: (item: Persona, items?: Persona[]) => void;
}
const empty: PersonaFields = { name: '', traits: '', prompt: '', style: 'precise' };

export default function PersonaPicker({ items, selected, prompt, detailed, onPrompt, onSelect }: Props) {
  const [editor, setEditor] = useState<'new' | 'edit' | 'delete' | null>(null);
  const [fields, setFields] = useState(empty);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  function open(mode: NonNullable<typeof editor>, copy = false) {
    setError('');
    setFields(mode === 'new' && !copy ? empty : {
      name: copy ? selected.name.slice(0, 20) + ' 副本' : selected.name,
      traits: selected.traits, style: selected.style, prompt: copy ? prompt : selected.prompt,
    });
    setEditor(mode);
  }
  async function save() {
    if (saving) return;
    setSaving(true);
    try {
      let id = selected.id;
      if (editor === 'delete') await runs.remove(selected);
      else if (editor === 'edit') await runs.update(selected, fields);
      else id = (await runs.create(fields)).id;
      const updated = await runs.personas();
      onSelect(updated.find(p => p.id === id) ?? updated[0], updated);
      setEditor(null);
    } catch (e) { setError(getApiErrorMessage(e, '保存失败，请刷新后重试')); }
    finally { setSaving(false); }
  }
  return <section className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-sm font-semibold">选择面试官</h2>
      <CrudButton onClick={() => open('new')}><Plus size={15}/>新建角色</CrudButton>
    </div>
    <div className="grid max-h-64 grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3 lg:grid-cols-5">
      {items.map(p => <button key={p.id} type="button" aria-pressed={p.id === selected.id} onClick={() => onSelect(p)}
        className="relative rounded-xl border border-border p-3 text-center transition hover:bg-surface-muted aria-pressed:border-brand aria-pressed:bg-brand-soft">
        {p.id === selected.id && <Check size={15} className="absolute right-2 top-2 text-brand"/>}
        <span className="mx-auto grid h-10 w-10 place-items-center rounded-full border border-border bg-surface text-lg font-semibold text-brand">{Array.from(p.name)[0]}</span>
        <span className="mt-1 block truncate text-sm font-medium" title={p.name}>{p.name}</span>
        <span className="block truncate text-xs text-muted">{p.traits}</span>
      </button>)}
    </div>
    <div className="rounded-xl bg-surface-muted p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <label htmlFor="role-prompt" className="break-all text-sm font-medium">{selected.name} · {selected.preset ? '系统预设' : '我的角色'}{prompt !== selected.prompt && ' · 仅本场修改'}</label>
        <div className="flex flex-wrap gap-1">
          {!selected.preset && <>
            <button className="tool-button" onClick={() => open('edit')}><Pencil size={13}/>编辑角色</button>
            <button className="tool-button" onClick={() => open('delete')} aria-label="删除角色"><Trash2 size={14}/></button>
          </>}
          <button className="tool-button" onClick={() => open('new', true)}><Copy size={13}/>另存为新角色</button>
        </div>
      </div>
      <Textarea id="role-prompt" value={prompt} onChange={e => onPrompt(e.currentTarget.value)} maxLength={2000} autosize minRows={2} maxRows={6}/>
      <div className="mt-2 flex items-center justify-between gap-2 text-xs text-muted">
        <span>{detailed ? '提示词仅用于本场提问，不参与评分。' : '快速出题按「' + styles[selected.style] + '」风格提问。完整提示词仅在详细出题模式生效。'}</span>
        {prompt !== selected.prompt && <button className="shrink-0 text-brand" onClick={() => onPrompt(selected.prompt)}>恢复默认</button>}
      </div>
    </div>
    <Modal opened={!!editor} onClose={() => !saving && setEditor(null)} centered title={editor === 'delete' ? '删除角色' : editor === 'edit' ? '编辑个人角色' : '新建个人角色'}>
      <div className="space-y-3">
        {editor === 'delete' ? <p>删除「{selected.name}」？已开始的面试会保留原有设定。</p> : <>
          <TextInput label="姓名" maxLength={24} value={fields.name} onChange={e => setFields({ ...fields, name: e.currentTarget.value })}/>
          <TextInput label="性格标签" maxLength={24} value={fields.traits} onChange={e => setFields({ ...fields, traits: e.currentTarget.value })}/>
          <Select label="提问风格" allowDeselect={false} data={Object.entries(styles).map(([value, label]) => ({ value, label }))}
            value={fields.style} onChange={value => value && setFields({ ...fields, style: value as Persona['style'] })}/>
          <Textarea label="角色提示词" rows={5} maxLength={2000} value={fields.prompt} onChange={e => setFields({ ...fields, prompt: e.currentTarget.value })}/>
        </>}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <button className="tool-button" disabled={saving} onClick={() => setEditor(null)}>取消</button>
          <CrudButton loading={saving} disabled={editor !== 'delete' && (!fields.name.trim() || !fields.traits.trim() || !fields.prompt.trim())} onClick={save}>
            {editor === 'delete' ? '确认删除' : '保存并选用'}
          </CrudButton>
        </div>
      </div>
    </Modal>
  </section>;
}
