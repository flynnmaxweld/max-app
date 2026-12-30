import { useEffect, useState } from 'react';
import { generateDataKey } from './crypto';
import { InMemoryDriveAdapter, SyncDevice } from './syncEngine';
import type { NoteRecord, SyncStatus } from './types';

interface SimState {
  drive: InMemoryDriveAdapter;
  deviceA: SyncDevice;
  deviceB: SyncDevice;
}

export function App() {
  const [sim, setSim] = useState<SimState | null>(null);
  const [notesA, setNotesA] = useState<NoteRecord[]>([]);
  const [notesB, setNotesB] = useState<NoteRecord[]>([]);
  const [statusA, setStatusA] = useState<SyncStatus>('Saved on device');
  const [statusB, setStatusB] = useState<SyncStatus>('Saved on device');
  const [draftTitle, setDraftTitle] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [fileCount, setFileCount] = useState(0);

  useEffect(() => {
    void (async () => {
      const key = await generateDataKey();
      const drive = new InMemoryDriveAdapter();
      const deviceA = new SyncDevice('device-A', key, drive);
      const deviceB = new SyncDevice('device-B', key, drive);
      setSim({ drive, deviceA, deviceB });
    })();
  }, []);

  const refresh = (s: SimState) => {
    setNotesA(s.deviceA.getNotes());
    setNotesB(s.deviceB.getNotes());
    setFileCount(s.drive.getTotalFiles());
    setStatusA(s.deviceA.getPendingCount() > 0 ? 'Saved on device' : 'Synced');
    setStatusB(s.deviceB.getPendingCount() > 0 ? 'Saved on device' : 'Synced');
  };

  if (!sim) return <p style={{ padding: 24, fontFamily: 'sans-serif' }}>Generating 256-bit vault key…</p>;

  const addNote = (which: 'A' | 'B') => {
    const dev = which === 'A' ? sim.deviceA : sim.deviceB;
    const id = 'note-' + crypto.randomUUID().slice(0, 6);
    dev.upsertNote(id, { title: draftTitle || 'Untitled note', body: draftBody || 'Offline capture' });
    setDraftTitle('');
    setDraftBody('');
    refresh(sim);
  };

  const editTitle = (which: 'A' | 'B', note: NoteRecord) => {
    const dev = which === 'A' ? sim.deviceA : sim.deviceB;
    dev.upsertNote(note.id, { title: `${note.title} (${which})` });
    refresh(sim);
  };

  const syncDevice = async (which: 'A' | 'B') => {
    if (which === 'A') setStatusA('Syncing');
    else setStatusB('Syncing');
    const dev = which === 'A' ? sim.deviceA : sim.deviceB;
    await dev.sync();
    refresh(sim);
  };

  return (
    <main style={{ maxWidth: 920, margin: '32px auto', padding: '0 16px', fontFamily: 'system-ui, sans-serif' }}>
      <h1>MAX — Section 13 Encrypted Sync Prototype</h1>
      <p style={{ color: '#555' }}>
        Shared simulated Drive files (AES-256-GCM encrypted): <strong>{fileCount}</strong>
      </p>

      <section style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
        <input
          placeholder="Note title"
          value={draftTitle}
          onChange={(e) => setDraftTitle(e.target.value)}
          style={{ flex: 1, padding: 8 }}
        />
        <input
          placeholder="Note body"
          value={draftBody}
          onChange={(e) => setDraftBody(e.target.value)}
          style={{ flex: 2, padding: 8 }}
        />
        <button onClick={() => addNote('A')}>Add on A</button>
        <button onClick={() => addNote('B')}>Add on B</button>
      </section>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        {(['A', 'B'] as const).map((which) => {
          const notes = which === 'A' ? notesA : notesB;
          const status = which === 'A' ? statusA : statusB;
          return (
            <section key={which} style={{ border: '1px solid #ddd', borderRadius: 8, padding: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 style={{ margin: 0 }}>Device {which}</h2>
                <span style={{ fontSize: 12, color: '#555' }}>{status}</span>
              </div>
              <button style={{ marginTop: 12 }} onClick={() => void syncDevice(which)}>
                Sync Device {which}
              </button>
              <ul style={{ listStyle: 'none', padding: 0, marginTop: 12 }}>
                {notes.map((n) => (
                  <li key={n.id} style={{ borderTop: '1px solid #eee', padding: '8px 0' }}>
                    <strong>{n.title}</strong>
                    <div style={{ fontSize: 13, color: '#444' }}>{n.body}</div>
                    <div style={{ fontSize: 11, color: '#777' }}>
                      rev {n.revision} · clock {n.clock} · conflicts {n.conflicts.length}
                    </div>
                    <button style={{ marginTop: 4, fontSize: 12 }} onClick={() => editTitle(which, n)}>
                      Edit title
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </main>
  );
}
