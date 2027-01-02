import React, { useEffect, useRef } from 'react';

/** Textarea that grows to fit its content — on mount, on value change and
 *  while typing — so long plan/benefit copy is never hidden in a fixed box. */
export const AutoGrowTextarea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement>> = (props) => {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const resize = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  };
  useEffect(resize, [props.value, props.defaultValue]);
  return (
    <textarea
      {...props}
      ref={ref}
      rows={props.rows ?? 1}
      onInput={(e) => { resize(); props.onInput?.(e); }}
      style={{ overflow: 'hidden', resize: 'none', ...props.style }}
    />
  );
};
