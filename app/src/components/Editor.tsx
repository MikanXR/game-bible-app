import { useRef, useState } from 'react';
import type { Tree } from '../model';
import { insertMedia } from '../media';
import { NodePicker } from './NodePicker';

/** Markdown editor: a plain textarea with a small toolbar, plus paste/drop for images, audio and video. */
export function Editor({ nodeId, value, onChange, tree }: { nodeId: string; value: string; onChange: (v: string) => void; tree: Tree }) {
  const ta = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [fullRes, setFullRes] = useState(false);
  const [linking, setLinking] = useState(false);

  const insert = (before: string, after = '', placeholder = '') => {
    const el = ta.current!;
    const { selectionStart: s, selectionEnd: e } = el;
    const sel = value.slice(s, e) || placeholder;
    const next = value.slice(0, s) + before + sel + after + value.slice(e);
    onChange(next);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(s + before.length, s + before.length + sel.length); });
  };

  const linePrefix = (prefix: string) => {
    const el = ta.current!;
    const s = value.lastIndexOf('\n', el.selectionStart - 1) + 1;
    onChange(value.slice(0, s) + prefix + value.slice(s));
    requestAnimationFrame(() => el.focus());
  };

  const addFiles = async (files: FileList | File[]) => {
    const list = [...files];
    if (!list.length) return;
    setNote(null);
    const pos = ta.current && document.activeElement === ta.current ? ta.current.selectionStart : value.length;
    let snippets = '';
    for (const f of list) {
      setBusy(`Adding ${f.name}…`);
      try {
        const r = await insertMedia(nodeId, f, { fullResolution: fullRes });
        snippets += `\n${r.markdown}\n`;
        if (r.warning) setNote(r.warning);
      } catch (e) { setNote((e as Error).message); }
    }
    setBusy(null);
    if (snippets) onChange(value.slice(0, pos) + snippets + value.slice(pos));
  };

  return (
    <div className="editor">
      <div className="toolbar">
        <button title="Heading" onClick={() => linePrefix('## ')}>H</button>
        <button title="Bold" onClick={() => insert('**', '**', 'bold')}><b>B</b></button>
        <button title="Italic" onClick={() => insert('*', '*', 'italic')}><i>I</i></button>
        <button title="Bulleted list" onClick={() => linePrefix('- ')}>•</button>
        <button title="Numbered list" onClick={() => linePrefix('1. ')}>1.</button>
        <button title="Checklist" onClick={() => linePrefix('- [ ] ')}>☐</button>
        <button title="Table" onClick={() => insert('\n| Column | Column |\n| --- | --- |\n| | |\n')}>▦</button>
        <button title="Link to another node" onClick={() => setLinking(!linking)}>[[ ]]</button>
        <button title="Add image, audio or video" onClick={() => file.current?.click()}>＋ Media</button>
        <label className="small muted check" title="Skip resizing and compressing images">
          <input type="checkbox" checked={fullRes} onChange={(e) => setFullRes(e.target.checked)} /> Full-res images
        </label>
        <input ref={file} type="file" hidden multiple accept="image/*,video/*,audio/*" onChange={(e) => { if (e.target.files) void addFiles(e.target.files); e.target.value = ''; }} />
      </div>
      {linking && (
        <div className="link-pick">
          <NodePicker tree={tree} autoFocus exclude={(id) => id === nodeId} onPick={(id) => {
            setLinking(false);
            if (id) insert(`[[${tree.get(id)!.meta.title}]]`);
          }} />
        </div>
      )}
      <textarea
        ref={ta}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onPaste={(e) => { const fs = [...e.clipboardData.files]; if (fs.length) { e.preventDefault(); void addFiles(fs); } }}
        onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); void addFiles(e.dataTransfer.files); } }}
        onDragOver={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'b') { e.preventDefault(); insert('**', '**'); }
          if ((e.metaKey || e.ctrlKey) && e.key === 'i') { e.preventDefault(); insert('*', '*'); }
        }}
        spellCheck
        placeholder="Write in Markdown. Paste or drop images, audio and video. [[Title]] links to another node."
      />
      {(busy || note) && <p className={`small ${note && !busy ? 'note' : 'muted'}`}>{busy ?? note}</p>}
    </div>
  );
}
