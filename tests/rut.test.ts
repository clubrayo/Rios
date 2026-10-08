import { describe, expect, it } from "vitest";
import { formatearRut, normalizarRut, validarRut } from "@/lib/chile/rut";

describe("RUT", () => {
  it("valida el RUT de la empresa", () => {
    expect(validarRut("77.169.576-0")).toBe(true);
    expect(formatearRut("771695760")).toBe("77.169.576-0");
    expect(normalizarRut("77.169.576-0")).toBe("77169576-0");
  });
  it("acepta dígito verificador K", () => {
    expect(validarRut("10.000.013-K")).toBe(true);
    expect(validarRut("10000013k")).toBe(true);
  });
  it("rechaza dígitos verificadores incorrectos y basura", () => {
    expect(validarRut("77.169.576-1")).toBe(false);
    expect(validarRut("abc")).toBe(false);
    expect(validarRut("")).toBe(false);
  });
});
