/**
 * @medicine-wheel/graph-viz/wheel — the look
 *
 * Colour is CSS, never an attribute: a host re-skins the canvas by declaring
 * `--mwc-*`, as it would `--slc-*` on the stateloom canvas. The sheet travels
 * with the component, so there is no stylesheet to remember to import.
 */
export const WHEEL_CANVAS_CSS = `
.mwc{--mwc-bg:#0a0a1a;--mwc-panel:#14142b;--mwc-line:rgba(255,255,255,.16);--mwc-ink:#f3f4f6;--mwc-soft:#b6bccb;
--mwc-east:#ffd700;--mwc-south:#ff6b62;--mwc-west:#8fa6d8;--mwc-north:#f7f5f0;--mwc-heart:#b99cf0;
--mwc-gold:#ffd75e;--mwc-thread:#8b93ad;--mwc-lit:#7fe3d0;--mwc-ts:1;
position:relative;overflow:hidden;width:100%;background:var(--mwc-bg);color:var(--mwc-ink);
font-size:calc(14px*var(--mwc-ts));line-height:1.4;touch-action:none;-webkit-user-select:none;user-select:none}
.mwc--light{--mwc-bg:#fbfaf6;--mwc-panel:#fff;--mwc-line:rgba(20,20,40,.2);--mwc-ink:#1b1b2b;--mwc-soft:#565c70;
--mwc-east:#a87c00;--mwc-south:#c22a22;--mwc-west:#3f5488;--mwc-north:#6d6a60;--mwc-heart:#7650c0;
--mwc-gold:#a87c00;--mwc-thread:#7d8496;--mwc-lit:#0b7d6b}
.mwc *{box-sizing:border-box}
.mwc-svg{position:absolute;inset:0;width:100%;height:100%;display:block;outline:none;cursor:grab}
.mwc-svg:focus-visible{box-shadow:inset 0 0 0 3px var(--mwc-lit)}
.mwc[data-mode=panning] .mwc-svg{cursor:grabbing}
.mwc[data-mode=pointing] .mwc-svg{cursor:pointer}
.mwc[data-mode=mark] .mwc-svg,.mwc[data-mode=weave] .mwc-svg{cursor:crosshair}
.mwc text{font-family:inherit}
.mwc-east{--c:var(--mwc-east)}.mwc-south{--c:var(--mwc-south)}.mwc-west{--c:var(--mwc-west)}.mwc-north{--c:var(--mwc-north)}.mwc-heart{--c:var(--mwc-heart)}
.mwc-ground{fill:var(--c);fill-opacity:.055;stroke:none;transition:fill-opacity .2s}
.mwc-ground--on{fill-opacity:.15}
.mwc-hoop{fill:none;stroke:var(--c);stroke-opacity:.85}
.mwc-band{fill:none;stroke:var(--c);stroke-opacity:.2;vector-effect:non-scaling-stroke}
.mwc-hub{fill:var(--mwc-heart);fill-opacity:.05;stroke:var(--mwc-line);vector-effect:non-scaling-stroke}
.mwc-letter{fill:var(--c);font-weight:700;letter-spacing:.06em}
.mwc-letter tspan{font-weight:400;fill-opacity:.8}
.mwc-heart-word{fill:var(--mwc-soft);text-anchor:middle}
.mwc-rest{transition:opacity .22s}
.mwc-rest--dim{opacity:.16}
.mwc-threads{fill:none;stroke:var(--mwc-thread);stroke-opacity:calc(.22*var(--mwc-far,1));stroke-width:1;vector-effect:non-scaling-stroke}
.mwc-threads--gold{stroke:var(--mwc-gold);stroke-opacity:calc(.7*var(--mwc-far,1));stroke-width:1.5;stroke-dasharray:7 4}
.mwc--moving .mwc-threads--gold,.mwc--moving .mwc-thread--gold{animation:mwc-flow 1.6s linear infinite}
@keyframes mwc-flow{to{stroke-dashoffset:-22}}
.mwc-seats{fill:var(--c);stroke:var(--mwc-bg);stroke-width:1;vector-effect:non-scaling-stroke}
.mwc-thread{fill:none;stroke:var(--mwc-lit);stroke-opacity:.8;stroke-width:1.8;vector-effect:non-scaling-stroke}
.mwc-thread--gold{stroke:var(--mwc-gold);stroke-dasharray:7 4}
.mwc-thread--held{stroke-opacity:1;stroke-width:3.6}
.mwc-tip{fill:var(--mwc-lit)}
.mwc-ring{fill:none;stroke:var(--mwc-ink);stroke-width:2.5;vector-effect:non-scaling-stroke}
.mwc-ring--hover{stroke-width:1.5;stroke-opacity:.8}
.mwc-ring--found{stroke:var(--mwc-gold);stroke-dasharray:3 3}
.mwc-arrive{fill:none;stroke:var(--mwc-lit);stroke-width:3;vector-effect:non-scaling-stroke;transform-box:fill-box;transform-origin:center;animation:mwc-arrive 1.4s ease-out 2 both}
@keyframes mwc-arrive{from{transform:scale(.4);opacity:1}to{transform:scale(2.6);opacity:0}}
.mwc-word{fill:var(--mwc-ink);paint-order:stroke;stroke:var(--mwc-bg);stroke-linejoin:round;dominant-baseline:central}
.mwc-word--kind{fill:var(--c);font-weight:700}
.mwc-word--main{font-weight:700}
.mwc-word--thread{fill:var(--mwc-lit);font-style:italic}
.mwc-lasso{fill:var(--mwc-lit);fill-opacity:.12;stroke:var(--mwc-lit);stroke-width:2;stroke-dasharray:6 4;vector-effect:non-scaling-stroke}
.mwc-bloom{animation:mwc-bloom .42s cubic-bezier(.2,.8,.2,1) both}
@keyframes mwc-bloom{from{opacity:0;transform:scale(.88)}to{opacity:1;transform:scale(1)}}
.mwc-panel{position:absolute;z-index:5;background:var(--mwc-panel);border:1px solid var(--mwc-line);border-radius:12px;box-shadow:0 8px 26px rgba(0,0,0,.35)}
.mwc button,.mwc input,.mwc select,.mwc textarea{font:inherit;color:inherit}
.mwc button{min-height:34px;min-width:34px;padding:4px 10px;border-radius:8px;border:1px solid transparent;background:transparent;cursor:pointer}
.mwc button:hover:not(:disabled){background:color-mix(in srgb,var(--mwc-ink) 12%,transparent)}
.mwc button:focus-visible,.mwc input:focus-visible,.mwc select:focus-visible,.mwc textarea:focus-visible{outline:3px solid var(--mwc-lit);outline-offset:1px}
.mwc button:disabled{opacity:.45;cursor:default}
.mwc button[aria-pressed=true]{background:color-mix(in srgb,var(--mwc-lit) 24%,transparent);border-color:var(--mwc-lit)}
.mwc-main{background:color-mix(in srgb,var(--mwc-lit) 20%,transparent)!important;border-color:var(--mwc-lit)!important}
.mwc-danger{color:var(--mwc-south)!important}
.mwc input,.mwc select,.mwc textarea{width:100%;padding:7px 9px;border-radius:8px;border:1px solid var(--mwc-line);background:var(--mwc-bg)}
.mwc-top{left:10px;top:10px;right:10px;display:flex;gap:8px;align-items:flex-start;pointer-events:none;background:none;border:0;box-shadow:none}
.mwc-top>*{pointer-events:auto}
.mwc-crumbs{display:flex;flex-wrap:wrap;align-items:center;min-width:0;position:static;padding:2px 4px}
.mwc-crumbs button{max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mwc-crumbs [aria-current]{font-weight:700}
.mwc-find{position:relative;width:240px;margin-left:auto}
.mwc-find ul{position:absolute;top:calc(100% + 4px);right:0;width:min(340px,80vw);max-height:300px;overflow:auto;margin:0;padding:4px;list-style:none}
.mwc-find li button,.mwc-list button{display:block;width:100%;text-align:left}
.mwc small{color:var(--mwc-soft);font-size:.86em}
.mwc-hud{right:10px;bottom:10px;display:flex;flex-wrap:wrap;justify-content:flex-end;max-width:calc(100% - 20px);padding:3px;gap:2px}
.mwc-card{left:10px;bottom:10px;width:min(300px,calc(100% - 20px));max-height:min(56%,360px);overflow:auto;padding:12px;touch-action:pan-y}
.mwc-card h4,.mwc-compose h4{margin:0 30px 2px 0;font-size:1.08em;overflow-wrap:anywhere}
.mwc-x{position:absolute;right:6px;top:6px}
.mwc-row{display:flex;flex-wrap:wrap;gap:4px;margin-top:8px}
.mwc-list{margin:6px 0 0;padding:0;list-style:none}
.mwc-map{right:10px;bottom:62px;width:132px;height:132px;padding:4px;cursor:pointer}
.mwc-map svg{display:block;width:100%;height:100%}
.mwc-map rect{fill:var(--mwc-ink);fill-opacity:.1;stroke:var(--mwc-ink)}
.mwc-caption{left:50%;bottom:62px;transform:translateX(-50%);width:min(560px,calc(100% - 20px));padding:12px 14px;z-index:7}
.mwc-caption p{margin:4px 0 0;font-size:1.12em}
.mwc-dots{display:flex;gap:6px;align-items:center;margin:0 auto}
.mwc-dots i{width:8px;height:8px;border-radius:9px;background:var(--mwc-line)}
.mwc-dots i[data-on]{background:var(--mwc-lit)}
.mwc-pin{position:absolute!important;z-index:4;width:30px;height:30px;min-width:0!important;min-height:0!important;padding:0!important;border-radius:50% 50% 50% 4px!important;transform:translate(-4px,-32px);background:var(--mwc-gold)!important;color:#1b1b2b!important;font-weight:800!important;border:2px solid var(--mwc-bg)!important}
.mwc-pin[data-status=answered]{background:var(--mwc-lit)!important}
.mwc-pin[data-status=resolved]{opacity:.5}
.mwc-compose{width:min(320px,calc(100% - 20px));padding:12px;z-index:8;max-height:80%;overflow:auto}
.mwc-compose blockquote{margin:8px 0 0;padding:6px 10px;border-left:3px solid var(--mwc-gold);overflow-wrap:anywhere;user-select:text}
.mwc-compose blockquote[data-role=agent]{border-color:var(--mwc-lit)}
.mwc-menu{padding:5px;min-width:210px;max-width:290px;z-index:9}
.mwc-menu button{display:block;width:100%;text-align:left}
.mwc-help{right:10px;bottom:62px;width:min(430px,calc(100% - 20px));max-height:calc(100% - 130px);overflow:auto;padding:14px;z-index:8;touch-action:pan-y}
.mwc-help dl{display:grid;grid-template-columns:auto 1fr;gap:4px 14px;margin:8px 0}
.mwc-help dt{font-weight:700}.mwc-help dd{margin:0;color:var(--mwc-soft)}
.mwc-hint{left:50%;top:60px;transform:translateX(-50%);padding:6px 14px;z-index:6;white-space:nowrap}
.mwc-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
@media (pointer:coarse){.mwc button{min-height:44px;min-width:44px}}
@media (max-width:640px){.mwc-top{flex-wrap:wrap}.mwc-find{width:100%;margin:0}.mwc-map{display:none}.mwc-caption,.mwc-card{bottom:112px}.mwc-card{width:calc(100% - 20px);max-height:38%}.mwc-hint{top:110px}}
@media (prefers-reduced-motion:reduce){.mwc *{animation:none!important;transition:none!important}}
`;
