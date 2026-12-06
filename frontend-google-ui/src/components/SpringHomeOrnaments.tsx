import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/src/lib/utils";

type Side = "left" | "right";

function InteractiveLantern({ side }: { side: Side }) {
  const [hovered, setHovered] = useState(false);
  const [tailLit, setTailLit] = useState(false);
  const tailTimerRef = useRef<number | null>(null);

  const isLit = hovered || tailLit;

  const triggerPassGlow = useCallback(() => {
    setTailLit(true);
    if (tailTimerRef.current !== null) {
      window.clearTimeout(tailTimerRef.current);
    }
    tailTimerRef.current = window.setTimeout(() => {
      setTailLit(false);
      tailTimerRef.current = null;
    }, 680);
  }, []);

  useEffect(() => {
    return () => {
      if (tailTimerRef.current !== null) {
        window.clearTimeout(tailTimerRef.current);
      }
    };
  }, []);

  return (
    <div
      className={cn(
        "spring-lantern-item",
        side === "left" ? "spring-lantern-left" : "spring-lantern-right",
        isLit && "is-lit",
      )}
      onPointerEnter={() => {
        setHovered(true);
        triggerPassGlow();
      }}
      onPointerLeave={() => {
        setHovered(false);
      }}
      aria-hidden="true"
    >
      {/* Ambient warm backlight */}
      <span className="spring-lantern-ambient" />
      {/* Original lantern artwork */}
      <span className="spring-lantern-art" />
      {/* Inner core candlelight bloom */}
      <span className="spring-lantern-core" />
    </div>
  );
}

function StaticFirecracker({ side }: { side: Side }) {
  return (
    <div
      className={cn(
        "spring-firecracker-item",
        side === "left" ? "spring-firecracker-left" : "spring-firecracker-right",
      )}
      aria-hidden="true"
    >
      <span className="spring-firecracker-art" />
    </div>
  );
}

export default function SpringHomeOrnaments() {
  return (
    <div className="spring-home-ornaments" aria-hidden="true">
      <div className="spring-ornament-cluster spring-ornament-cluster-left">
        <InteractiveLantern side="left" />
        <StaticFirecracker side="left" />
      </div>
      <div className="spring-ornament-cluster spring-ornament-cluster-right">
        <StaticFirecracker side="right" />
        <InteractiveLantern side="right" />
      </div>
    </div>
  );
}
