// Ilustraciones SVG en línea: usan los tokens de color (funcionan en claro y oscuro). Decorativas → aria-hidden.

// Login: panel clínico con monitor de pulso, portapapeles y estetoscopio flotando
export const ClinicArt = () => (
  <svg className="art" viewBox="0 0 420 360" aria-hidden="true">
    <circle cx="210" cy="180" r="150" fill="var(--primary-soft)" opacity=".55" />
    <circle cx="210" cy="180" r="110" fill="var(--card)" opacity=".35" />
    {/* monitor */}
    <g className="float-a">
      <rect x="95" y="95" width="230" height="150" rx="18" fill="var(--card)" stroke="var(--border)" />
      <rect x="95" y="95" width="230" height="30" rx="18" fill="var(--primary)" />
      <rect x="95" y="112" width="230" height="13" fill="var(--primary)" />
      <circle cx="115" cy="110" r="4" fill="var(--on-primary)" opacity=".8" />
      <circle cx="129" cy="110" r="4" fill="var(--on-primary)" opacity=".5" />
      <path className="ecg" d="M110 190h45l12-30 16 58 14-44 10 16h35l10-22 12 22h51" fill="none" stroke="var(--primary)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="115" y="222" width="60" height="8" rx="4" fill="var(--muted-soft)" />
      <rect x="185" y="222" width="36" height="8" rx="4" fill="var(--accent)" opacity=".8" />
    </g>
    {/* portapapeles */}
    <g className="float-b">
      <rect x="290" y="200" width="88" height="110" rx="12" fill="var(--card)" stroke="var(--border)" />
      <rect x="315" y="192" width="38" height="16" rx="6" fill="var(--accent)" />
      <rect x="305" y="226" width="58" height="7" rx="3.5" fill="var(--primary-soft)" />
      <rect x="305" y="242" width="44" height="7" rx="3.5" fill="var(--muted-soft)" />
      <rect x="305" y="258" width="52" height="7" rx="3.5" fill="var(--muted-soft)" />
      <path d="m306 285 7 7 13-14" fill="none" stroke="var(--primary)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </g>
    {/* cruz médica */}
    <g className="float-c">
      <rect x="40" y="230" width="70" height="70" rx="18" fill="var(--primary)" />
      <path d="M68 248h14v12h12v14H82v12H68v-12H56v-14h12z" fill="var(--on-primary)" />
    </g>
    {/* corazón */}
    <g className="float-b">
      <circle cx="80" cy="70" r="28" fill="var(--card)" stroke="var(--border)" />
      <path d="M80 83s-14-8-14-17a7 7 0 0 1 14-3 7 7 0 0 1 14 3c0 9-14 17-14 17z" fill="var(--accent)" />
    </g>
    <circle className="float-c" cx="350" cy="70" r="10" fill="var(--accent)" opacity=".7" />
    <circle className="float-a" cx="380" cy="130" r="5" fill="var(--primary)" opacity=".6" />
    <circle className="float-a" cx="40" cy="160" r="6" fill="var(--primary)" opacity=".4" />
  </svg>
);

// Inicio: banner con calendario, pulso y escudo
export const HeroArt = () => (
  <svg className="art hero-art" viewBox="0 0 260 150" aria-hidden="true">
    <circle cx="170" cy="75" r="70" fill="var(--on-primary)" opacity=".1" />
    <g className="float-a">
      <rect x="110" y="25" width="110" height="96" rx="14" fill="var(--card)" />
      <rect x="110" y="25" width="110" height="24" rx="14" fill="var(--accent)" />
      <rect x="110" y="38" width="110" height="11" fill="var(--accent)" />
      {[0, 1, 2, 3].map(c => [0, 1, 2].map(r => <rect key={`${c}${r}`} x={122 + c * 24} y={60 + r * 18} width="14" height="10" rx="3"
        fill={c === 2 && r === 1 ? 'var(--primary)' : 'var(--muted-soft)'} />))}
    </g>
    <g className="float-b">
      <rect x="40" y="70" width="86" height="56" rx="12" fill="var(--card)" />
      <path className="ecg" d="M50 100h16l6-14 8 26 7-18 5 6h22" fill="none" stroke="var(--primary)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </g>
    <g className="float-c">
      <path d="M222 92l18 7v12c0 12-18 20-18 20s-18-8-18-20V99z" fill="var(--on-primary)" opacity=".95" />
      <path d="m214 112 6 6 10-11" fill="none" stroke="var(--primary)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  </svg>
);
