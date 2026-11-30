declare function send(): void
export const A = () => <textarea onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); send() } }} />
