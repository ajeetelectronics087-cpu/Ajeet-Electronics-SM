import React, { useEffect, useState } from 'react';

export type MascotMood =
  | 'idle'
  | 'typing'
  | 'password-hidden'
  | 'password-peek'
  | 'error'
  | 'success';

interface LoginMascotProps {
  mood: MascotMood;
  /** 0 (left) to 1 (right) text/cursor progress while typing */
  lookProgress: number;
  /** Incrementing key to re-trigger weeping animation on consecutive errors */
  errorTrigger: number;
}

export const LoginMascot: React.FC<LoginMascotProps> = ({
  mood,
  lookProgress,
  errorTrigger,
}) => {
  const [isBlinking, setIsBlinking] = useState(false);

  // Natural periodic eye blinking when eyes are open
  useEffect(() => {
    if (mood === 'password-hidden' || mood === 'success') {
      setIsBlinking(false);
      return;
    }

    let timeoutId: number;
    let closeTimerId: number;
    let doubleBlinkTimerId: number;

    const scheduleBlink = () => {
      const delay = 2700 + Math.random() * 2400;
      timeoutId = window.setTimeout(() => {
        setIsBlinking(true);
        closeTimerId = window.setTimeout(() => {
          setIsBlinking(false);
          if (Math.random() < 0.25) {
            doubleBlinkTimerId = window.setTimeout(() => {
              setIsBlinking(true);
              closeTimerId = window.setTimeout(() => {
                setIsBlinking(false);
                scheduleBlink();
              }, 125);
            }, 140);
          } else {
            scheduleBlink();
          }
        }, 135);
      }, delay);
    };

    scheduleBlink();
    return () => {
      window.clearTimeout(timeoutId);
      window.clearTimeout(closeTimerId);
      window.clearTimeout(doubleBlinkTimerId);
    };
  }, [mood]);

  const clampedProgress = Math.max(0, Math.min(1, lookProgress));
  const horizontalBias = clampedProgress * 2 - 1; // -1 (left) to +1 (right)

  let pupilX = 0;
  let pupilY = 0;
  let headRotate = 0;
  let headX = 0;
  let headY = 0;

  if (mood === 'typing') {
    pupilX = horizontalBias * 5.8;
    pupilY = 4.2;
    headRotate = horizontalBias * 5;
    headX = horizontalBias * 4.5;
    headY = 3;
  } else if (mood === 'password-hidden') {
    pupilX = 0;
    pupilY = 2;
    headY = 4;
  } else if (mood === 'password-peek') {
    pupilX = 2.6;
    pupilY = 3.5;
    headRotate = -5;
    headX = -2.5;
    headY = 2;
  } else if (mood === 'error') {
    pupilX = 0;
    pupilY = 2.5;
    headY = 3;
  } else if (mood === 'success') {
    pupilX = 0;
    pupilY = -1;
    headY = -2;
  }

  // Animated Paws / Hands transforms (center rest at x=56/184, y=150)
  // Eyes sit at (92, 79) and (148, 79)
  let leftPawTransform = 'translate(0px, 0px) rotate(0deg)';
  let rightPawTransform = 'translate(0px, 0px) rotate(0deg)';

  if (mood === 'password-hidden') {
    leftPawTransform = 'translate(34px, -72px) rotate(18deg)';
    rightPawTransform = 'translate(-34px, -72px) rotate(-18deg)';
  } else if (mood === 'password-peek') {
    leftPawTransform = 'translate(34px, -72px) rotate(18deg)';
    rightPawTransform = 'translate(-18px, -34px) rotate(-10deg)';
  } else if (mood === 'success') {
    leftPawTransform = 'translate(-4px, -16px) rotate(-16deg)';
    rightPawTransform = 'translate(4px, -16px) rotate(16deg)';
  } else if (mood === 'error') {
    leftPawTransform = 'translate(10px, -10px) rotate(10deg)';
    rightPawTransform = 'translate(-10px, -10px) rotate(-10deg)';
  }

  // Expressive Eyebrows
  let leftBrowTransform = 'translate(0px, 0px) rotate(0deg)';
  let rightBrowTransform = 'translate(0px, 0px) rotate(0deg)';

  if (mood === 'typing') {
    leftBrowTransform = 'translate(0px, 2px) rotate(-3deg)';
    rightBrowTransform = 'translate(0px, 2px) rotate(3deg)';
  } else if (mood === 'password-peek') {
    leftBrowTransform = 'translate(0px, -1px) rotate(-4deg)';
    rightBrowTransform = 'translate(0px, -4px) rotate(-10deg)';
  } else if (mood === 'error') {
    leftBrowTransform = 'translate(1.5px, 2.5px) rotate(-19deg)';
    rightBrowTransform = 'translate(-1.5px, 2.5px) rotate(19deg)';
  } else if (mood === 'success') {
    leftBrowTransform = 'translate(0px, -5px) rotate(-8deg)';
    rightBrowTransform = 'translate(0px, -5px) rotate(8deg)';
  }

  const wrapperAnimationClass =
    mood === 'error'
      ? 'ae-mascot-weep'
      : mood === 'success'
        ? 'ae-mascot-laugh'
        : 'ae-mascot-breathe';

  const wrapperKey =
    mood === 'error'
      ? `error-${errorTrigger}`
      : mood === 'success'
        ? 'success'
        : 'base';

  const leftEyeClosed = isBlinking || mood === 'password-hidden' || mood === 'password-peek';
  const rightEyeClosed = isBlinking || mood === 'password-hidden';

  return (
    <div
      aria-hidden="true"
      style={{ transform: 'translateZ(36px)' }}
      className="pointer-events-none select-none relative z-30 flex justify-center -mb-4 sm:-mb-5"
    >
      <div className="h-[104px] w-[160px] sm:h-[122px] sm:w-[190px]">
        <svg
          viewBox="0 0 240 172"
          className="h-full w-full overflow-visible"
        >
          <defs>
            <radialGradient id="aeTeddyFur" cx="50%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="68%" stopColor="#f3f7fd" />
              <stop offset="100%" stopColor="#dce7f5" />
            </radialGradient>
            <linearGradient id="aeTeddyPaw" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="100%" stopColor="#e2ecf8" />
            </linearGradient>
            <linearGradient id="aeTeddyBody" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#fafcff" />
              <stop offset="100%" stopColor="#d7e3f3" />
            </linearGradient>
            <linearGradient id="aeTearGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#bae6fd" />
              <stop offset="100%" stopColor="#38bdf8" />
            </linearGradient>
          </defs>

          {/* Soft contact shadow along the card top edge */}
          <ellipse cx="120" cy="162" rx="88" ry="9" fill="rgba(2, 8, 22, 0.5)" />

          <g key={wrapperKey} className={wrapperAnimationClass}>
            {/* Bear Shoulders / Upper Torso peeking over card edge */}
            <path
              d="M44,166 C48,134 78,122 120,122 C162,122 192,134 196,166 Z"
              fill="url(#aeTeddyBody)"
              stroke="rgba(148,163,184,0.65)"
              strokeWidth="1.6"
            />

            {/* Head & Facial Features */}
            <g
              style={{
                transform: `translate(${headX}px, ${headY}px) rotate(${headRotate}deg)`,
                transformOrigin: '120px 104px',
                transition: 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
              }}
            >
              {/* Round Fluffy Bear Ears */}
              <g>
                <circle
                  cx="59"
                  cy="52"
                  r="22"
                  fill="url(#aeTeddyFur)"
                  stroke="rgba(148,163,184,0.65)"
                  strokeWidth="1.6"
                />
                <circle cx="59" cy="53" r="12" fill="#cfe2f7" />

                <circle
                  cx="181"
                  cy="52"
                  r="22"
                  fill="url(#aeTeddyFur)"
                  stroke="rgba(148,163,184,0.65)"
                  strokeWidth="1.6"
                />
                <circle cx="181" cy="53" r="12" fill="#cfe2f7" />
              </g>

              {/* Fluffy Rounded Head + Top Fur Tuft */}
              <path
                d="M55,90
                   C55,56 79,34 106,33
                   Q113,20 120,31
                   Q128,19 135,33
                   C161,34 185,56 185,90
                   C189,106 184,121 173,130
                   C159,141 141,144 120,144
                   C99,144 81,141 67,130
                   C56,121 51,106 55,90 Z"
                fill="url(#aeTeddyFur)"
                stroke="rgba(148,163,184,0.68)"
                strokeWidth="1.7"
              />

              {/* Soft Face Highlight */}
              <ellipse cx="120" cy="92" rx="49" ry="40" fill="rgba(255, 255, 255, 0.78)" />

              {/* Rosy Cheeks */}
              <ellipse
                cx="75"
                cy="101"
                rx="11"
                ry="6"
                fill="#fda4af"
                style={{
                  opacity:
                    mood === 'success'
                      ? 0.72
                      : mood === 'password-peek'
                        ? 0.52
                        : mood === 'error'
                          ? 0.22
                          : 0.34,
                  transition: 'opacity 220ms ease',
                }}
              />
              <ellipse
                cx="165"
                cy="101"
                rx="11"
                ry="6"
                fill="#fda4af"
                style={{
                  opacity:
                    mood === 'success'
                      ? 0.72
                      : mood === 'password-peek'
                        ? 0.52
                        : mood === 'error'
                          ? 0.22
                          : 0.34,
                  transition: 'opacity 220ms ease',
                }}
              />

              {/* Laughing Joy Spark Lines when Laughing */}
              {mood === 'success' && (
                <g stroke="#fbbf24" strokeWidth="2.4" strokeLinecap="round" opacity="0.9">
                  <line x1="36" y1="74" x2="45" y2="79" />
                  <line x1="34" y1="88" x2="43" y2="88" />
                  <line x1="204" y1="74" x2="195" y2="79" />
                  <line x1="206" y1="88" x2="197" y2="88" />
                </g>
              )}

              {/* Snout / Muzzle Pad */}
              <ellipse
                cx="120"
                cy="107"
                rx="27"
                ry="19"
                fill="#eaf2fc"
                stroke="rgba(148,163,184,0.34)"
                strokeWidth="1.1"
              />

              {/* Cute Nose */}
              <path
                d="M111.5,95.5 Q120,92 128.5,95.5 Q125.5,104.5 120,105.5 Q114.5,104.5 111.5,95.5 Z"
                fill="#1e293b"
              />
              <ellipse cx="116.5" cy="95.8" rx="3" ry="1.3" fill="rgba(255,255,255,0.65)" />

              {/* Expressive Eyebrows */}
              <path
                d="M79,62 Q92,56 103,61"
                fill="none"
                stroke="#334155"
                strokeWidth="3.5"
                strokeLinecap="round"
                style={{
                  transform: leftBrowTransform,
                  transformOrigin: '91px 60px',
                  transition: 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
                }}
              />
              <path
                d="M137,61 Q148,56 161,62"
                fill="none"
                stroke="#334155"
                strokeWidth="3.5"
                strokeLinecap="round"
                style={{
                  transform: rightBrowTransform,
                  transformOrigin: '149px 60px',
                  transition: 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
                }}
              />

              {/* Eyes */}
              {mood === 'success' ? (
                /* Laughing Joyful Squeezed Eyes */
                <g>
                  <path
                    d="M81,82 Q92,69 103,82"
                    fill="none"
                    stroke="#0f172a"
                    strokeWidth="4.2"
                    strokeLinecap="round"
                  />
                  <path
                    d="M137,82 Q148,69 159,82"
                    fill="none"
                    stroke="#0f172a"
                    strokeWidth="4.2"
                    strokeLinecap="round"
                  />
                </g>
              ) : (
                <g>
                  {/* Left Eye */}
                  <g
                    style={{
                      transform: `scaleY(${leftEyeClosed ? 0.08 : 1})`,
                      transformOrigin: '92px 79px',
                      transition: 'transform 115ms ease-in-out',
                    }}
                  >
                    <circle
                      cx="92"
                      cy="79"
                      r="13"
                      fill="#ffffff"
                      stroke="rgba(148,163,184,0.52)"
                      strokeWidth="1.3"
                    />
                    <g
                      style={{
                        transform: `translate(${pupilX}px, ${pupilY}px)`,
                        transition: 'transform 160ms cubic-bezier(0.16, 1, 0.3, 1)',
                      }}
                    >
                      <circle cx="92" cy="79" r="8" fill="#0f172a" />
                      <circle cx="89.4" cy="76.2" r="2.7" fill="#ffffff" />
                      <circle cx="94.4" cy="81.4" r="1.2" fill="rgba(255,255,255,0.82)" />
                    </g>
                    {mood === 'error' && (
                      <path
                        d="M80,84 Q92,92 104,84 Q98,92 92,92 Q86,92 80,84 Z"
                        fill="#7dd3fc"
                        opacity="0.85"
                      />
                    )}
                  </g>

                  {/* Right Eye */}
                  <g
                    style={{
                      transform: `scaleY(${rightEyeClosed ? 0.08 : 1})`,
                      transformOrigin: '148px 79px',
                      transition: 'transform 115ms ease-in-out',
                    }}
                  >
                    <circle
                      cx="148"
                      cy="79"
                      r="13"
                      fill="#ffffff"
                      stroke="rgba(148,163,184,0.52)"
                      strokeWidth="1.3"
                    />
                    <g
                      style={{
                        transform: `translate(${pupilX}px, ${pupilY}px)`,
                        transition: 'transform 160ms cubic-bezier(0.16, 1, 0.3, 1)',
                      }}
                    >
                      <circle cx="148" cy="79" r="8" fill="#0f172a" />
                      <circle cx="145.4" cy="76.2" r="2.7" fill="#ffffff" />
                      <circle cx="150.4" cy="81.4" r="1.2" fill="rgba(255,255,255,0.82)" />
                    </g>
                    {mood === 'error' && (
                      <path
                        d="M136,84 Q148,92 160,84 Q154,92 148,92 Q142,92 136,84 Z"
                        fill="#7dd3fc"
                        opacity="0.85"
                      />
                    )}
                  </g>
                </g>
              )}

              {/* Falling Weeping Tears on Error State */}
              {mood === 'error' && (
                <g>
                  <path
                    className="ae-tear-drop-left"
                    d="M82,88 C82,88 76.5,96 76.5,99.5 A5.5,5.5 0 1,0 87.5,99.5 C87.5,96 82,88 82,88 Z"
                    fill="url(#aeTearGrad)"
                  />
                  <path
                    className="ae-tear-drop-right"
                    d="M158,88 C158,88 152.5,96 152.5,99.5 A5.5,5.5 0 1,0 163.5,99.5 C163.5,96 158,88 158,88 Z"
                    fill="url(#aeTearGrad)"
                  />
                </g>
              )}

              {/* Expressive Mouth (Laughing / Weeping / Peeking / Smiling) */}
              {mood === 'success' ? (
                <g>
                  <path
                    d="M104,109 Q120,130 136,109 Z"
                    fill="#1e293b"
                    stroke="#1e293b"
                    strokeWidth="1.6"
                    strokeLinejoin="round"
                  />
                  <ellipse cx="120" cy="119" rx="8.5" ry="4" fill="#fb7185" />
                </g>
              ) : mood === 'error' ? (
                <g>
                  <path
                    d="M106,120 Q120,107 134,120"
                    fill="none"
                    stroke="#1e293b"
                    strokeWidth="3.3"
                    strokeLinecap="round"
                  />
                  <path
                    d="M113,115 Q120,111 127,115"
                    fill="none"
                    stroke="#94a3b8"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                </g>
              ) : mood === 'password-peek' ? (
                <path
                  d="M111,113 Q120,120.5 130,111"
                  fill="none"
                  stroke="#1e293b"
                  strokeWidth="3.1"
                  strokeLinecap="round"
                />
              ) : (
                <path
                  d="M108,112 Q120,121 132,112"
                  fill="none"
                  stroke="#1e293b"
                  strokeWidth="3.1"
                  strokeLinecap="round"
                />
              )}
            </g>

            {/* Left Animated Paw / Hand */}
            <g
              style={{
                transform: leftPawTransform,
                transformOrigin: '56px 150px',
                transition: 'transform 320ms cubic-bezier(0.16, 1, 0.3, 1)',
                willChange: 'transform',
              }}
            >
              <rect
                x="33"
                y="124"
                width="46"
                height="52"
                rx="23"
                fill="url(#aeTeddyPaw)"
                stroke="rgba(148,163,184,0.72)"
                strokeWidth="1.7"
              />
              <ellipse cx="56" cy="152" rx="10.5" ry="8" fill="#c7dbf2" />
              <circle cx="45.5" cy="138" r="3.6" fill="#c7dbf2" />
              <circle cx="56" cy="135" r="3.6" fill="#c7dbf2" />
              <circle cx="66.5" cy="138" r="3.6" fill="#c7dbf2" />
            </g>

            {/* Right Animated Paw / Hand */}
            <g
              style={{
                transform: rightPawTransform,
                transformOrigin: '184px 150px',
                transition: 'transform 320ms cubic-bezier(0.16, 1, 0.3, 1)',
                willChange: 'transform',
              }}
            >
              <rect
                x="161"
                y="124"
                width="46"
                height="52"
                rx="23"
                fill="url(#aeTeddyPaw)"
                stroke="rgba(148,163,184,0.72)"
                strokeWidth="1.7"
              />
              <ellipse cx="184" cy="152" rx="10.5" ry="8" fill="#c7dbf2" />
              <circle cx="173.5" cy="138" r="3.6" fill="#c7dbf2" />
              <circle cx="184" cy="135" r="3.6" fill="#c7dbf2" />
              <circle cx="194.5" cy="138" r="3.6" fill="#c7dbf2" />
            </g>
          </g>
        </svg>
      </div>
    </div>
  );
};
