import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { supabase } from '@/lib/supabase';

const tasks = {
  T1: 'Create a trip', T2: 'Join the trip', T3: 'Suggest an activity',
  T4: 'Create a poll and vote', T5: 'Confirm and schedule', T6: 'Find the scheduled stop',
} as const;
type Task = keyof typeof tasks;
type Kind = 'participant' | 'rehearsal';
type Outcome = {
  session_code: string; participant_code: string; role: 'organizer' | 'member'; task_id: Task;
  evidence_kind: Kind; completed: boolean; elapsed_seconds: number; needed_help: boolean;
  confidence: number | null; observation: string; created_at: string;
};

function csvCell(value: string | number | boolean | null) {
  let cell = value === null ? '' : String(value);
  // Spreadsheet programs may treat leading whitespace and control characters as part of a formula.
  if (/^[\s\u0000-\u001f]*[=+\-@]/.test(cell)) cell = `'${cell}`;
  return `"${cell.replace(/"/g, '""')}"`;
}

function download(rows: Outcome[]) {
  const keys: (keyof Outcome)[] = ['session_code', 'participant_code', 'role', 'task_id', 'evidence_kind', 'completed', 'elapsed_seconds', 'needed_help', 'confidence', 'observation', 'created_at'];
  const csv = [keys.map(csvCell).join(','), ...rows.map((row) => keys.map((key) => csvCell(row[key])).join(','))].join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'travelwise-test-outcomes.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Choice<T extends string>({ label, options, value, onChange }: { label: string; options: { value: T; label: string }[]; value: T | null; onChange: (value: T) => void }) {
  const theme = useTheme();
  return (
    <View style={styles.group}>
      <ThemedText type="caption" style={styles.bold}>{label}</ThemedText>
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.choices}>
        {options.map((option) => (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={`${label} ${option.label}`}
            accessibilityState={{ checked: value === option.value }}
            onPress={() => onChange(option.value)}
            style={[styles.choice, {
              borderColor: theme.primary,
              backgroundColor: value === option.value ? theme.primarySoft : theme.surface,
            }]}>
            <ThemedText type="caption">{option.label}</ThemedText>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function median(values: number[]) {
  if (!values.length) return '—';
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return `${sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2} sec`;
}

export function TestOutcomes({ tripId }: { tripId: string }) {
  const theme = useTheme();
  const [rows, setRows] = useState<Outcome[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [session, setSession] = useState('');
  const [participant, setParticipant] = useState('');
  const [role, setRole] = useState<'organizer' | 'member' | null>(null);
  const [task, setTask] = useState<Task | null>(null);
  const [kind, setKind] = useState<Kind | null>(null);
  const [completed, setCompleted] = useState<'yes' | 'no' | null>(null);
  const [help, setHelp] = useState<'yes' | 'no' | null>(null);
  const [elapsed, setElapsed] = useState('');
  const [confidence, setConfidence] = useState('');
  const [observation, setObservation] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true); setLoadError('');
      const all: Outcome[] = [];
      // Fetch every page so counts and raw export do not silently stop at the server row limit.
      for (let offset = 0; ; offset += 500) {
        const { data, error } = await supabase.from('trip_test_outcomes').select('session_code,participant_code,role,task_id,evidence_kind,completed,elapsed_seconds,needed_help,confidence,observation,created_at').eq('trip_id', tripId).order('created_at', { ascending: true }).order('id', { ascending: true }).range(offset, offset + 499);
        if (cancelled) return;
        if (error) { setLoadError(error.message); setLoading(false); return; }
        all.push(...(data as Outcome[]));
        if (data.length < 500) break;
      }
      if (!cancelled) { setRows(all); setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [tripId, revision]);

  const save = useCallback(async () => {
    const codePattern = /^(?=.{2,32}$)(?=.*\d)[A-Za-z0-9][A-Za-z0-9_-]*$/;
    const sessionCode = session.trim().toUpperCase();
    const participantCode = participant.trim().toUpperCase();
    if (!codePattern.test(sessionCode) || !codePattern.test(participantCode)) { setMessage('Use 2–32 character codes with at least one digit, using only letters, numbers, hyphens or underscores. Do not use names or emails.'); return; }
    if (!role || !task || !kind || !completed || !help) { setMessage('Choose the evidence type, role, task, completion and help status.'); return; }
    if (!/^\d+$/.test(elapsed) || Number(elapsed) > 86400) { setMessage('Enter elapsed time as whole seconds from 0 to 86400.'); return; }
    if (confidence && !/^[1-5]$/.test(confidence)) { setMessage('Confidence must be blank or a whole number from 1 to 5.'); return; }
    setSaving(true); setMessage('');
    const { error } = await supabase.from('trip_test_outcomes').insert({ trip_id: tripId, session_code: sessionCode, participant_code: participantCode, role, task_id: task, evidence_kind: kind, completed: completed === 'yes', elapsed_seconds: Number(elapsed), needed_help: help === 'yes', confidence: confidence ? Number(confidence) : null, observation: observation.trim() });
    setSaving(false);
    if (error) { setMessage(error.code === '23505' ? 'This task is already recorded for that evidence type, session and participant. No duplicate was saved.' : `Couldn’t save outcome: ${error.message}`); return; }
    setMessage('Outcome saved. You can record the next task.'); setTask(null); setCompleted(null); setHelp(null); setElapsed(''); setConfidence(''); setObservation(''); setRevision((v) => v + 1);
  }, [session, participant, role, task, kind, completed, help, elapsed, confidence, observation, tripId]);

  return <View style={styles.section}>
    <View style={styles.header}><View style={styles.flex}><ThemedText type="heading" accessibilityRole="header">Field test outcomes</ThemedText><ThemedText type="caption" themeColor="textSecondary">One row per person and task. Rehearsals are synthetic, not human test evidence.</ThemedText></View><Button label="Refresh outcomes" variant="soft" onPress={() => setRevision((v) => v + 1)} disabled={loading} />{Platform.OS === 'web' && <Button label="Download raw CSV" variant="outline" disabled={loading || !!loadError || rows.length === 0} onPress={() => download(rows)} />}</View>
    {Platform.OS !== 'web' && <ThemedText type="caption" themeColor="textSecondary">Open this dashboard on the web to download the raw CSV.</ThemedText>}
    {loading ? <ActivityIndicator color={theme.primary} /> : loadError ? <ThemedText>Couldn’t load outcomes: {loadError}</ThemedText> : <>
      {(['participant', 'rehearsal'] as Kind[]).map((evidence) => {
        const group = rows.filter((row) => row.evidence_kind === evidence);
        const people = new Set(group.map((row) => `${row.session_code}\0${row.participant_code}`));
        return <Card key={evidence} style={styles.group}><ThemedText type="smallBold">{evidence === 'participant' ? 'Participant observations' : 'Synthetic rehearsals'} · {people.size} {people.size === 1 ? 'person' : 'people'} · {group.length} attempts</ThemedText>{(Object.keys(tasks) as Task[]).map((id) => {
          const attempts = group.filter((row) => row.task_id === id);
          const successful = attempts.filter((row) => row.completed);
          const helped = new Set(attempts.filter((row) => row.needed_help).map((row) => `${row.session_code}\0${row.participant_code}`)).size;
          return <View key={id} style={[styles.summaryRow, { borderColor: theme.border }]}><ThemedText type="smallBold">{id} · {tasks[id]}</ThemedText><ThemedText type="caption" themeColor="textSecondary">Completed {successful.length}/{attempts.length} · Median successful time {median(successful.map((row) => row.elapsed_seconds))} · {helped} needed help</ThemedText></View>;
        })}</Card>;
      })}
    </>}
    <Card style={styles.group}><ThemedText type="heading" accessibilityRole="header">Record an outcome</ThemedText><ThemedText type="caption" themeColor="textSecondary">Use assigned codes, not names or emails. Record only with appropriate permission; notes must not contain identifying details.</ThemedText>
      <Field label="Session code" placeholder="e.g. S01" value={session} onChangeText={setSession} autoCapitalize="characters" autoCorrect={false} maxLength={32} />
      <Field label="Participant code" placeholder="e.g. P01" value={participant} onChangeText={setParticipant} autoCapitalize="characters" autoCorrect={false} maxLength={32} />
      <Choice label="Evidence type" value={kind} onChange={setKind} options={[{ value: 'participant', label: 'Participant' }, { value: 'rehearsal', label: 'Rehearsal' }]} />
      <Choice label="Participant role" value={role} onChange={setRole} options={[{ value: 'organizer', label: 'Organizer' }, { value: 'member', label: 'Member' }]} />
      <Choice label="Task" value={task} onChange={setTask} options={(Object.keys(tasks) as Task[]).map((id) => ({ value: id, label: `${id} · ${tasks[id]}` }))} />
      <Choice label="Completed?" value={completed} onChange={setCompleted} options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]} />
      <Choice label="Needed help?" value={help} onChange={setHelp} options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]} />
      <Field label="Elapsed seconds" keyboardType="number-pad" value={elapsed} onChangeText={setElapsed} maxLength={5} hint="From reading the prompt to completion or abandonment." />
      <Field label="Confidence (optional, 1–5)" keyboardType="number-pad" value={confidence} onChangeText={setConfidence} maxLength={1} hint="Leave blank if unknown." />
      <Field label="Observation (optional)" value={observation} onChangeText={setObservation} multiline maxLength={1000} hint="Describe blockers without identifying details; quote only with permission." />
      {!!message && <ThemedText accessibilityLiveRegion="polite">{message}</ThemedText>}
      <Button label={saving ? 'Saving…' : 'Save outcome'} onPress={save} disabled={saving} />
    </Card>
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: Spacing.three }, header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.two }, flex: { flexGrow: 1, flexBasis: 240 }, group: { gap: Spacing.two }, bold: { fontWeight: '700' }, choices: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }, choice: { minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.three, borderWidth: 1, borderRadius: 8 }, summaryRow: { paddingVertical: Spacing.two, borderBottomWidth: StyleSheet.hairlineWidth, gap: Spacing.one },
});
