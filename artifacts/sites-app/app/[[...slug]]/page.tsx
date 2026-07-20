import ClientShell from "../../src/ClientShell";
import BootScreen from "../../../wifi-sim/src/components/BootScreen";

export default function Page() {
  return (
    <>
      <BootScreen id="spark-server-boot" />
      <ClientShell />
    </>
  );
}
