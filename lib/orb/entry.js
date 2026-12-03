export { ThinkingOrb } from "thinking-orbs";
export { ShaderOrb } from "../orbkit/orbkit-core";
import { shdr01Orb } from "../orbkit/shdr-01";
import { shdr02Orb } from "../orbkit/shdr-02";
import { shdr03Orb } from "../orbkit/shdr-03";
import { shdr04Orb } from "../orbkit/shdr-04";
import { shdr05Orb } from "../orbkit/shdr-05";
import { shdr06Orb } from "../orbkit/shdr-06";
import { shdr07Orb } from "../orbkit/shdr-07";
import { shdr08Orb } from "../orbkit/shdr-08";
import { shdr09Orb } from "../orbkit/shdr-09";
import { shdr10Orb } from "../orbkit/shdr-10";
import { shdr11Orb } from "../orbkit/shdr-11";
import { shdr12Orb } from "../orbkit/shdr-12";
import { shdr13Orb } from "../orbkit/shdr-13";
import { shdr14Orb } from "../orbkit/shdr-14";
import { shdr15Orb } from "../orbkit/shdr-15";
import { shdr16Orb } from "../orbkit/shdr-16";
import { shdr17Orb } from "../orbkit/shdr-17";
import { shdr18Orb } from "../orbkit/shdr-18";
import { shdr19Orb } from "../orbkit/shdr-19";
import { shdr20Orb } from "../orbkit/shdr-20";
import { shdr21Orb } from "../orbkit/shdr-21";
import { shdr22Orb } from "../orbkit/shdr-22";
import { shdr23Orb } from "../orbkit/shdr-23";
import { shdr24Orb } from "../orbkit/shdr-24";
import { shdr25Orb } from "../orbkit/shdr-25";
import { shdr26Orb } from "../orbkit/shdr-26";
import { shdr27Orb } from "../orbkit/shdr-27";
import { shdr28Orb } from "../orbkit/shdr-28";
import { shdr29Orb } from "../orbkit/shdr-29";
import { shdr30Orb } from "../orbkit/shdr-30";
import { shdr31Orb } from "../orbkit/shdr-31";
import { shdr32Orb } from "../orbkit/shdr-32";
import { shdr33Orb } from "../orbkit/shdr-33";

export const SHDR_VARIANTS = [
  shdr01Orb, shdr02Orb, shdr03Orb, shdr04Orb, shdr05Orb, shdr06Orb,
  shdr07Orb, shdr08Orb, shdr09Orb, shdr10Orb, shdr11Orb, shdr12Orb,
  shdr13Orb, shdr14Orb, shdr15Orb, shdr16Orb, shdr17Orb, shdr18Orb,
  shdr19Orb, shdr20Orb, shdr21Orb, shdr22Orb, shdr23Orb, shdr24Orb,
  shdr25Orb, shdr26Orb, shdr27Orb, shdr28Orb, shdr29Orb, shdr30Orb,
  shdr31Orb, shdr32Orb, shdr33Orb
].map((variant) => ({ id: variant.key, label: variant.label, variant }));
