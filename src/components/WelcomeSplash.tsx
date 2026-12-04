import React, { useEffect, useState } from 'react';

interface WelcomeSplashProps {
  visible: boolean;
  onComplete: () => void;
}

export const WelcomeSplash: React.FC<WelcomeSplashProps> = ({ visible, onComplete }) => {
  const [lightsOn, setLightsOn] = useState(false);

  useEffect(() => {
    if (!visible) {
      setLightsOn(false);
      return;
    }
    const lightsTimer = window.setTimeout(() => setLightsOn(true), 3650);
    const doneTimer = window.setTimeout(() => onComplete(), 5100);
    return () => {
      window.clearTimeout(lightsTimer);
      window.clearTimeout(doneTimer);
    };
  }, [visible, onComplete]);

  if (!visible) return null;

  return (
    <div
      className={`welcome-animation fixed inset-0 z-[99999] grid place-items-center overflow-hidden text-white ${
        lightsOn ? 'lights-on' : ''
      }`}
      aria-hidden="true"
    >
      <button
        type="button"
        onClick={onComplete}
        className="absolute right-5 top-5 z-20 rounded-lg bg-white/15 px-3.5 py-1.5 text-xs font-semibold text-white backdrop-blur hover:bg-white/25"
      >
        Skip Intro →
      </button>

      <div className="welcome-scene relative h-[min(560px,92vh)] min-h-[440px] w-[min(760px,96vw)] overflow-hidden max-[520px]:h-[500px] max-[520px]:min-h-0 max-[520px]:scale-90">
        <div className="splash-stars absolute inset-0" />
        <div className="welcome-cloud absolute left-[8%] top-[76px] text-[44px]">☁</div>
        <div className="welcome-sun absolute left-[calc(50%-38px)] top-[34px] h-[76px] w-[76px] rounded-full" />
        <div className="grid-pole absolute right-[8%] top-[150px] h-[245px] w-[9px] rounded max-[520px]:right-[3%] max-[520px]:top-[165px] max-[520px]:origin-top max-[520px]:scale-85" />
        <div className="grid-cable absolute right-[8.5%] top-[168px] h-[2px] w-0 max-[520px]:right-[4%]" />

        <div className="welcome-house absolute left-1/2 top-[130px] h-[238px] w-[300px] -translate-x-1/2 max-[520px]:top-[125px] max-[520px]:scale-[0.82]">
          <div className="house-roof absolute left-[5px] top-0" />
          <div className="solar-roof absolute left-[66px] top-[35px] z-[3] flex h-[62px] w-[168px] gap-[3px] rounded border-[3px] border-[#c4d9ec] bg-[#dceeff] p-[5px]">
            <span />
            <span />
            <span />
            <span />
          </div>
          <div className="house-body absolute left-[28px] top-[94px] h-[140px] w-[244px] rounded-t">
            <div className="house-window absolute left-[27px] top-[25px] h-[57px] w-[64px]" />
            <div className="house-window two absolute right-[27px] top-[25px] h-[57px] w-[64px]" />
            <div className="house-door absolute bottom-0 left-[103px] h-[82px] w-[43px] rounded-t-[5px] border-4 border-b-0 border-[#80502f] bg-[#a76d43]" />
          </div>
        </div>

        <div className="energy-path absolute left-1/2 top-[240px] h-0 w-[3px] -translate-x-1/2 max-[520px]:top-[225px]" />
        <div className="grid-energy absolute right-[8%] top-[380px] h-[3px] w-0" />

        <div className="welcome-inverter absolute left-[calc(50%-118px)] top-[395px] flex h-[74px] w-[100px] flex-col items-center justify-center gap-[2px] rounded-[10px] text-[#17334a] max-[520px]:left-[calc(50%-112px)] max-[520px]:top-[355px] max-[520px]:scale-90">
          <span>⚡</span>
          <b className="text-[10px] tracking-[1px]">INVERTER</b>
          <small className="text-[9px] font-extrabold text-[#168a58]">POWER ON</small>
        </div>

        <div className="welcome-battery absolute left-[calc(50%+18px)] top-[395px] flex h-[74px] w-[100px] flex-col items-center justify-center gap-[2px] rounded-[10px] text-[#17334a] max-[520px]:left-[calc(50%+12px)] max-[520px]:top-[355px] max-[520px]:scale-90">
          <span>▰</span>
          <b className="text-[10px] tracking-[1px]">BATTERY</b>
          <small className="text-[9px] font-extrabold text-[#168a58]">CHARGING</small>
          <div className="battery-level absolute bottom-[7px] left-[8px] right-[8px] h-[7px] overflow-hidden rounded-[9px] bg-[#aab9c5]" />
        </div>

        <div className="power-flow absolute left-0 right-0 top-[485px] text-center text-[13px] tracking-[2px] text-[#9cf3ff] max-[520px]:top-[440px]">
          SOLAR + GRID POWERING YOUR HOME
        </div>
        <div className="welcome-caption absolute left-0 right-0 top-[510px] text-center text-[clamp(20px,4vw,27px)] font-extrabold tracking-[0.4px] max-[520px]:top-[465px]">
          Ajeet Electronics SM
        </div>
        <div className="welcome-subtitle absolute left-0 right-0 top-[543px] text-center text-[12px] tracking-[1px] text-[#c7deed] max-[520px]:top-[497px]">
          WELCOME TO YOUR INVENTORY DASHBOARD
        </div>
      </div>
    </div>
  );
};
