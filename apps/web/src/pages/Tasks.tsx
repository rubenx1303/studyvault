import type { TaskLocalStatus } from '@studyvault/shared';
import { useQuery } from '@tanstack/react-query';
import { CheckSquare } from 'lucide-react';
import { useState } from 'react';
import { TaskRow } from '../components/rows';
import { Card, Empty, PageHeader, Select, Tabs } from '../components/ui';
import { api } from '../lib/api';

export function TasksPage() {
  const [status, setStatus] = useState<TaskLocalStatus | 'all'>('all');
  const [subjectId, setSubjectId] = useState<number | undefined>();
  const subjects = useQuery({ queryKey: ['subjects'], queryFn: api.subjects });
  const { data = [] } = useQuery({ queryKey: ['tasks', subjectId], queryFn: () => api.tasks({ subjectId }) });
  const count = (s: TaskLocalStatus) => data.filter((t) => t.localStatus === s).length;
  const list = status === 'all' ? data : data.filter((t) => t.localStatus === status);

  return (
    <div>
      <PageHeader
        title="Tareas"
        subtitle="Entregas sincronizadas del campus. El estado es local de StudyVault: nunca se modifica nada en CESUR."
        actions={
          <Select
            value={subjectId ?? ''}
            onChange={(e) => setSubjectId(Number(e.target.value) || undefined)}
            aria-label="Filtrar por asignatura"
          >
            <option value="">Todas las asignaturas</option>
            {subjects.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        }
      />
      <div className="mb-4">
        <Tabs
          value={status}
          onChange={setStatus}
          tabs={[
            { id: 'all', label: 'Todas', count: data.length },
            { id: 'pending', label: 'Pendientes', count: count('pending') },
            { id: 'in_progress', label: 'En progreso', count: count('in_progress') },
            { id: 'done', label: 'Terminadas', count: count('done') },
          ]}
        />
      </div>
      <Card className="animate-in p-2">
        {list.length ? (
          list.map((t) => <TaskRow key={t.id} task={t} />)
        ) : (
          <Empty icon={<CheckSquare className="size-5" />} title="No hay tareas aquí" />
        )}
      </Card>
    </div>
  );
}
