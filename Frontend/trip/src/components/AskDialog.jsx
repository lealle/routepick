import { useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { getQuestion, subscribe } from '../lib/ask';
import './AskDialog.css';

function Question({ title, text, ok, cancel, input, choices, danger, answer }) {
  const dialog = useRef(null);
  const label = useId();
  const [value, setValue] = useState(input ?? '');
  const typed = value.trim();

  useLayoutEffect(() => {
    const element = dialog.current;
    if (element.showModal) element.showModal();
    else element.open = true; // <dialog>를 모르는 이전 브라우저
    const field = element.querySelector('input');
    field?.focus();
    field?.select();
    return () => element.close?.();
  }, []);

  return (
    <dialog ref={dialog} className="rp-ask" data-danger={danger || undefined} aria-labelledby={label}
      aria-describedby={title && text ? `${label}-description` : undefined}
      onCancel={(event) => { event.preventDefault(); answer(null); }}
      onClick={(event) => { if (event.target === event.currentTarget) answer(null); }}>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (input === undefined) answer(true);
        else if (typed) answer(typed);
      }}>
        <p id={label} className="rp-ask-title">{title ?? text}</p>
        {title && text && <p id={`${label}-description`} className="rp-ask-text">{text}</p>}
        {input !== undefined && (
          <input aria-labelledby={label} value={value} maxLength={100} enterKeyHint="done" autoComplete="off"
            onChange={({ target }) => setValue(target.value)} />
        )}
        {choices && (
          <div className="rp-ask-choices">
            {choices.map((choice) => (
              <button key={choice.value} type="button" onClick={() => answer(choice.value)}>
                {choice.label}{choice.note && <small>{choice.note}</small>}
              </button>
            ))}
          </div>
        )}
        <div className="rp-ask-buttons">
          <button type="button" onClick={() => answer(null)}>{cancel}</button>
          {!choices && <button type="submit" className="rp-ask-ok" disabled={input !== undefined && !typed}>{ok}</button>}
        </div>
      </form>
    </dialog>
  );
}

/** lib/ask.js의 질문을 보여 줍니다. App에 하나만 둡니다. */
export default function AskDialog() {
  const question = useSyncExternalStore(subscribe, getQuestion);
  // 모달이 열리면 react-modal이 #root를 낭독기에서 숨기므로 body에 바로 그린다
  return question && createPortal(<Question key={question.id} {...question} />, document.body);
}
