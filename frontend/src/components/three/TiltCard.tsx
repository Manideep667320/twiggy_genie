import React, { type ReactNode, useEffect, useRef, useState } from 'react';

export interface TiltCardProps {
  children: ReactNode;
  className?: string;
  disabled?: boolean;
}

function useTiltDisabled(disabledProp?: boolean): boolean {
  const [prefersReduced, setPrefersReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return (
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      window.matchMedia('(pointer: coarse)').matches
    );
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const motionMql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const pointerMql = window.matchMedia('(pointer: coarse)');

    const update = () => {
      setPrefersReduced(motionMql.matches || pointerMql.matches);
    };

    update();
    motionMql.addEventListener('change', update);
    pointerMql.addEventListener('change', update);
    return () => {
      motionMql.removeEventListener('change', update);
      pointerMql.removeEventListener('change', update);
    };
  }, []);

  return Boolean(disabledProp) || prefersReduced;
}

const MAX_TILT_DEG = 5.5;
const ACTIVE_TRANSITION = 'transform 120ms cubic-bezier(0.22, 1, 0.36, 1)';
const RETURN_TRANSITION = 'transform 550ms cubic-bezier(0.65, 0, 0.35, 1)';

export function TiltCard({ children, className = '', disabled = false }: TiltCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const glareRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const isDisabled = useTiltDisabled(disabled);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (isDisabled && cardRef.current) {
      cardRef.current.style.transform = '';
      cardRef.current.style.transition = '';
      if (innerRef.current) {
        innerRef.current.style.transform = '';
      }
      if (glareRef.current) {
        glareRef.current.style.opacity = '0';
      }
    }
  }, [isDisabled]);

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (isDisabled || !cardRef.current) return;

    const clientX = event.clientX;
    const clientY = event.clientY;

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
    }

    rafRef.current = requestAnimationFrame(() => {
      const el = cardRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const px = Math.min(Math.max((clientX - rect.left) / rect.width, 0), 1);
      const py = Math.min(Math.max((clientY - rect.top) / rect.height, 0), 1);

      const rotateY = (px - 0.5) * 2 * MAX_TILT_DEG;
      const rotateX = (0.5 - py) * 2 * MAX_TILT_DEG;

      el.style.transition = ACTIVE_TRANSITION;
      el.style.transform = `perspective(900px) rotateX(${rotateX.toFixed(2)}deg) rotateY(${rotateY.toFixed(2)}deg) scale3d(1.012, 1.012, 1.012)`;

      if (innerRef.current) {
        innerRef.current.style.transition = ACTIVE_TRANSITION;
        innerRef.current.style.transform = 'translateZ(10px)';
      }

      if (glareRef.current) {
        const gx = (px * 100).toFixed(1);
        const gy = (py * 100).toFixed(1);
        glareRef.current.style.opacity = '1';
        glareRef.current.style.background = `radial-gradient(circle 220px at ${gx}% ${gy}%, rgba(255, 250, 232, 0.24), rgba(246, 181, 27, 0.08) 45%, transparent 72%)`;
      }
    });
  };

  const resetTilt = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (cardRef.current) {
      cardRef.current.style.transition = RETURN_TRANSITION;
      cardRef.current.style.transform =
        'perspective(900px) rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)';
    }
    if (innerRef.current) {
      innerRef.current.style.transition = RETURN_TRANSITION;
      innerRef.current.style.transform = 'translateZ(0px)';
    }
    if (glareRef.current) {
      glareRef.current.style.opacity = '0';
    }
  };

  return (
    <div
      ref={cardRef}
      onPointerMove={isDisabled ? undefined : handlePointerMove}
      onPointerLeave={isDisabled ? undefined : resetTilt}
      onPointerCancel={isDisabled ? undefined : resetTilt}
      className={`relative will-change-transform ${className}`}
      style={isDisabled ? undefined : { transformStyle: 'preserve-3d' }}
    >
      <div ref={innerRef} className="h-full w-full">
        {children}
      </div>
      {!isDisabled && (
        <div
          ref={glareRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10 rounded-[inherit] opacity-0 transition-opacity duration-300"
        />
      )}
    </div>
  );
}

export default TiltCard;
