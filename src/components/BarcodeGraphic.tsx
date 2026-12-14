import { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';

interface BarcodeGraphicProps {
  value: string;
  height?: number;
  width?: number;
  displayValue?: boolean;
  className?: string;
}

export function BarcodeGraphic({
  value,
  height = 42,
  width = 1.6,
  displayValue = true,
  className = '',
}: BarcodeGraphicProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (!svgRef.current || !value) return;
    const isEan13 = /^\d{13}$/.test(value);
    const isEan8 = /^\d{8}$/.test(value);
    try {
      JsBarcode(svgRef.current, value, {
        format: isEan13 ? 'EAN13' : isEan8 ? 'EAN8' : 'CODE128',
        lineColor: '#0B132B',
        background: '#FFFFFF',
        width,
        height,
        displayValue,
        font: 'JetBrains Mono, monospace',
        fontSize: 11,
        margin: 4,
      });
    } catch {
      try {
        JsBarcode(svgRef.current, value, {
          format: 'CODE128',
          lineColor: '#0B132B',
          background: '#FFFFFF',
          width,
          height,
          displayValue,
          font: 'JetBrains Mono, monospace',
          fontSize: 11,
          margin: 4,
        });
      } catch {
        // Ignore unrenderable strings
      }
    }
  }, [value, height, width, displayValue]);

  return <svg ref={svgRef} className={`max-w-full bg-white ${className}`} aria-label={`Barcode ${value}`} />;
}
