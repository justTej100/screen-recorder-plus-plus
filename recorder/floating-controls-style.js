// Styles for the floating controls window. It is a separate page, so style.css doesn't apply to it.

export const FLOATING_CONTROLS_STYLE = /* css */ `
*{box-sizing:border-box}
html,body{margin:0;height:100%;background:#000;color:#fff;font:600 14px/1 system-ui,sans-serif}
body{display:flex;align-items:center;justify-content:center;overflow:hidden}
[hidden]{display:none!important}
.bar{display:flex;flex-direction:column;align-items:center;gap:4px;padding:10px}
.cambox{width:150px;height:150px;border-radius:50%;overflow:hidden;margin-bottom:10px;box-shadow:0 0 0 2px rgba(255,255,255,.4)}
.cambox video{display:block;width:100%;height:100%;object-fit:cover;transform:scaleX(-1)}
.st{display:flex;align-items:center;gap:6px;margin-top:6px;font-size:11px;letter-spacing:.08em}
.dot{width:8px;height:8px;border-radius:50%;background:#fff;animation:b 1.2s infinite}
.paused .dot{background:none;border:1.5px solid #fff;animation:none}
@keyframes b{50%{opacity:.2}}
@media(prefers-reduced-motion:reduce){.dot{animation:none}}
.time{font:700 18px ui-monospace,monospace;font-variant-numeric:tabular-nums;margin:2px 0 8px}
button{all:unset;box-sizing:border-box;width:44px;height:44px;display:grid;place-items:center;border-radius:13px;cursor:pointer;color:#fff;font:600 11px system-ui,sans-serif;overflow:hidden}
button:hover,button.armed{background:#fff;color:#000}
button:focus-visible{outline:2px solid #fff;outline-offset:2px}
button.stop{width:56px;height:56px;border-radius:16px;background:#fff;color:#000}
button.stop:hover{background:#000;color:#fff;box-shadow:inset 0 0 0 2px #fff}
svg{width:22px;height:22px;fill:currentColor}
`;
