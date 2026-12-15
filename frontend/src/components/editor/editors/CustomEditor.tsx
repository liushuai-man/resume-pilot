import CrudButton from '@/components/common/CrudButton';
import { FormGroup, TextInput } from './EditorCommon';
import type { SectionEditorProps } from './EditorCommon';
import { AIFieldActions } from '../AIFieldActions';
import { MarkdownTextarea } from '../MarkdownTextarea';

function generateItemId() {
  return `item-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
}

export function CustomEditor({
  sectionId,
  data,
  onChange,
}: SectionEditorProps) {
  const items = Array.isArray(data) ? data : [];

  const addItem = () => {
    const newItem = {
      id: generateItemId(),
      title: '',
      subtitle: '',
      date: '',
      description: '',
      tags: [] as string[],
    };
    onChange([...items, newItem]);
  };

  const updateItem = (index: number, updates: any) => {
    const newItems = [...items];
    newItems[index] = { ...newItems[index], ...updates };
    onChange(newItems);
  };

  const removeItem = (index: number) => {
    onChange(items.filter((_: any, i: number) => i !== index));
  };

  return (
    <div>
      <div style={{ marginBottom: '16px' }}>
        <CrudButton fullWidth
          onClick={addItem}
        >
          + 添加条目
        </CrudButton>
      </div>

      {items.map((item: any, index: number) => (
        <div
          key={item.id}
          style={{
            marginBottom: '20px',
            padding: '12px',
            border: '1px solid #e5e7eb',
            borderRadius: '8px',
            backgroundColor: '#fafafa',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '12px',
            }}
          >
            <span
              style={{ fontWeight: 500, fontSize: '14px', color: '#374151' }}
            >
              条目 {index + 1}
            </span>
            <CrudButton
              onClick={() => removeItem(index)}
            >
              删除
            </CrudButton>
          </div>

          <FormGroup label="标题">
            <TextInput
              value={item.title}
              onChange={(e) => updateItem(index, { title: e.target.value })}
              placeholder="标题"
            />
          </FormGroup>

          <div style={{ display: 'flex', gap: '12px' }}>
            <FormGroup label="副标题">
              <TextInput
                value={item.subtitle || ''}
                onChange={(e) =>
                  updateItem(index, { subtitle: e.target.value })
                }
                placeholder="副标题"
              />
            </FormGroup>
            <FormGroup label="时间">
              <TextInput
                value={item.date || ''}
                onChange={(e) => updateItem(index, { date: e.target.value })}
                placeholder="2024.01"
              />
            </FormGroup>
          </div>

          <FormGroup
          label="描述"
          labelExtra={
            <AIFieldActions
              sectionId={sectionId}
              fieldPath={`items.${index}.description`}
              content={item.description || ''}
              onPolish={(result) =>
                updateItem(index, { description: result })
              }
              onComplete={(result) =>
                updateItem(index, { description: result })
              }
            />
          }
        >
          <MarkdownTextarea
            value={item.description || ''}
            onChange={(val) => updateItem(index, { description: val })}
            placeholder="描述..."
            rows={3}
          />
        </FormGroup>
        </div>
      ))}
    </div>
  );
}
