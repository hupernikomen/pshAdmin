// src/services/atualizacaoService.js
import { Platform } from "react-native";
import SpInAppUpdates, { IAUUpdateKind } from "sp-react-native-in-app-updates";

export async function verificarAtualizacaoApp() {
  if (Platform.OS !== "android") return;

  try {
    const inAppUpdates = new SpInAppUpdates(__DEV__);
    const result = await inAppUpdates.checkNeedsUpdate();

    if (!result?.shouldUpdate) return;

    let updateType = null;
    if (result.isFlexibleUpdateAllowed) {
      updateType = IAUUpdateKind.FLEXIBLE;
    } else if (result.isImmediateUpdateAllowed) {
      updateType = IAUUpdateKind.IMMEDIATE;
    }

    if (!updateType) return;

    await inAppUpdates.startUpdate({
      updateType,
      updatePriority: 5,
    });
  } catch (e) {
    console.log("Erro na checagem de update:", e);
  }
}