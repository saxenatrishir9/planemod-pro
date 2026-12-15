import { Line } from '@react-three/drei';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { getAirframeVerticalOffsets } from '../physics/empirical.ts';
import { useAircraftStore } from '../store/useAircraftStore.ts';
import { getWingTipDroopOffsetZ } from './wingGeometry.ts';

function liftRatioToColor(ratio: number, target: THREE.Color): void {
  // Cyan (low cl) -> Emerald -> Amber -> Red (cl >= cl_max_section stall zone)
  const r = Math.max(0, ratio);
  if (r >= 1.0) {
    target.setRGB(0.95, 0.25, 0.25); // Red stall zone
    return;
  }
  if (r >= 0.72) {
    const t = (r - 0.72) / 0.28;
    target.setRGB(
      0.96 + (0.95 - 0.96) * t,
      0.62 + (0.25 - 0.62) * t,
      0.08 + (0.25 - 0.08) * t,
    );
    return;
  }
  if (r >= 0.4) {
    const t = (r - 0.4) / 0.32;
    target.setRGB(
      0.08 + (0.96 - 0.08) * t,
      0.78 + (0.62 - 0.78) * t,
      0.52 + (0.08 - 0.52) * t,
    );
    return;
  }
  const t = r / 0.4;
  target.setRGB(
    0.13 + (0.08 - 0.13) * t,
    0.83 + (0.78 - 0.83) * t,
    0.93 + (0.52 - 0.93) * t,
  );
}

/**
 * 3D Spanwise Lift Ribbon mounted along the main wing's quarter-chord line.
 * Scales dynamically with wingspan, quarter-chord sweep, dihedral, and local c_l(y).
 */
export function LiftRibbon() {
  const config = useAircraftStore((s) => s.config);
  const output = useAircraftStore((s) => s.output);

  const { ribbonGeo, ridgePoints, ridgeColors } = useMemo(() => {
    const {
      spanwise_y_m: ys,
      spanwise_cl: cls,
      spanwise_chord_m: chords,
      wing,
    } = output;
    const halfSpan = config.span_m * 0.5;
    const { zWingRoot } = getAirframeVerticalOffsets(config);
    const xQcRoot = config.x_le_root_m + 0.25 * wing.c_r;
    const xQcTip = wing.x_le_tip + 0.25 * wing.c_t;
    const clMax = Math.max(0.1, config.cl_max_section);

    // Construct stations from left tip (-b/2) through spanwise VLM strips to right tip (+b/2)
    interface Station {
      y: number;
      cl: number;
      chord: number;
    }
    const stations: Station[] = [{ y: -halfSpan, cl: 0.0, chord: wing.c_t }];
    for (let i = 0; i < ys.length; i++) {
      stations.push({ y: ys[i], cl: cls[i], chord: chords[i] });
    }
    stations.push({ y: halfSpan, cl: 0.0, chord: wing.c_t });

    const n = stations.length;
    const positions = new Float32Array(n * 2 * 3);
    const colors = new Float32Array(n * 2 * 3);
    const indices: number[] = [];
    const ridgePts: [number, number, number][] = [];
    const ridgeCols: [number, number, number][] = [];

    const tmpColor = new THREE.Color();
    const heightScale = 0.95;

    for (let i = 0; i < n; i++) {
      const st = stations[i];
      const eta = Math.min(1.0, Math.abs(st.y) / Math.max(halfSpan, 1e-6));
      const xQc = xQcRoot + eta * (xQcTip - xQcRoot);
      const zQc = zWingRoot + eta * wing.z_tip + getWingTipDroopOffsetZ(config, eta);
      const zBase = zQc + 0.065 * st.chord;
      const zTop = zBase + st.cl * heightScale;

      liftRatioToColor(st.cl / clMax, tmpColor);

      const baseOffset = i * 2 * 3;
      // Bottom vertex along quarter-chord upper wing surface
      positions[baseOffset + 0] = xQc;
      positions[baseOffset + 1] = st.y;
      positions[baseOffset + 2] = zBase;

      // Top vertex scaled by local c_l(y)
      positions[baseOffset + 3] = xQc;
      positions[baseOffset + 4] = st.y;
      positions[baseOffset + 5] = zTop;

      // Subtle base tint + bright top edge tint
      colors[baseOffset + 0] = tmpColor.r * 0.75;
      colors[baseOffset + 1] = tmpColor.g * 0.75;
      colors[baseOffset + 2] = tmpColor.b * 0.75;

      colors[baseOffset + 3] = tmpColor.r;
      colors[baseOffset + 4] = tmpColor.g;
      colors[baseOffset + 5] = tmpColor.b;

      ridgePts.push([xQc, st.y, zTop]);
      ridgeCols.push([tmpColor.r, tmpColor.g, tmpColor.b]);
    }

    for (let i = 0; i < n - 1; i++) {
      const b0 = i * 2;
      const t0 = i * 2 + 1;
      const b1 = (i + 1) * 2;
      const t1 = (i + 1) * 2 + 1;
      indices.push(b0, b1, t1, b0, t1, t0);
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geom.setIndex(indices);
    geom.computeVertexNormals();

    return {
      ribbonGeo: geom,
      ridgePoints: ridgePts,
      ridgeColors: ridgeCols,
    };
  }, [config, output]);

  useEffect(() => () => ribbonGeo.dispose(), [ribbonGeo]);

  return (
    <group>
      <mesh geometry={ribbonGeo} renderOrder={12}>
        <meshBasicMaterial
          vertexColors
          transparent
          opacity={0.44}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
      <Line
        points={ridgePoints}
        vertexColors={ridgeColors}
        lineWidth={2.2}
        transparent
        opacity={0.95}
      />
    </group>
  );
}
