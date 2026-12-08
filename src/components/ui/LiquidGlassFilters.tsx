/**
 * Hidden global SVG defining calibrated optical refraction and specular filters
 * (`#liquid-glass-lens` and `#liquid-glass-edge`) for physical liquid-glass edge
 * refraction. Positioned fixed at zero dimensions so it never affects document flow.
 */
export function LiquidGlassFilters() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      className="no-print"
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        width: 0,
        height: 0,
        overflow: 'hidden',
        pointerEvents: 'none',
      }}
    >
      <defs>
        <filter
          id="liquid-glass-lens"
          x="-6%"
          y="-6%"
          width="112%"
          height="112%"
          colorInterpolationFilters="sRGB"
        >
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.012 0.018"
            numOctaves={2}
            seed={7}
            result="noise"
          />
          <feGaussianBlur in="noise" stdDeviation="2.5" result="smoothNoise" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="smoothNoise"
            scale={6}
            xChannelSelector="R"
            yChannelSelector="G"
            result="displaced"
          />
          <feSpecularLighting
            in="smoothNoise"
            surfaceScale={1.4}
            specularConstant={0.45}
            specularExponent={26}
            lightingColor="#ffffff"
            result="specLight"
          >
            <fePointLight x={180} y={-80} z={220} />
          </feSpecularLighting>
          <feComposite in="specLight" in2="SourceAlpha" operator="in" result="specClip" />
          <feBlend in="displaced" in2="specClip" mode="screen" />
        </filter>

        <filter
          id="liquid-glass-edge"
          x="-4%"
          y="-4%"
          width="108%"
          height="108%"
          colorInterpolationFilters="sRGB"
        >
          <feTurbulence
            type="turbulence"
            baseFrequency="0.02 0.025"
            numOctaves={1}
            seed={11}
            result="edgeNoise"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="edgeNoise"
            scale={3}
            xChannelSelector="R"
            yChannelSelector="B"
          />
        </filter>
      </defs>
    </svg>
  );
}
