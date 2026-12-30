import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  isValidElement,
} from "react";
import {
  View,
  StyleSheet,
  Animated,
  Easing,
  PanResponder,
  TouchableOpacity,
  Pressable,
  LayoutAnimation,
  Platform,
  UIManager,
} from "react-native";
import { Circle, Ellipsis, Paperclip, Pencil } from "lucide-react-native";
import { usePreferences } from "../context/PreferencesContext";
import { useTheme } from "@react-navigation/native";
import AppText from "./AppText";
import HiddenValue from "./HiddenValue";
import FormattedValue from "./FormattedValue";

if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

const ACTION_WIDTH = 64;
const OPEN_THRESHOLD = 100;
// Duração única de abrir/fechar (card + ícone): um só movimento.
// Timing com easing (sem overshoot) em vez de spring: o spring
// ultrapassava o alvo e voltava, e como `marginRight` é layout
// (driver JS), cada correção de layout aparecia como tremor.
const OPEN_ANIM_DURATION = 500;

// Entrada dos botões de ação: eles são os últimos a aparecer — só
// depois do card terminar de estreitar (e do texto expandir) — e
// surgem um após o outro. A saída é junta e rápida, antes do card
// alargar.
const ACTION_IN_DELAY = 200;
const ACTION_STAGGER = 80;
const ACTION_IN_DURATION = 220;
const ACTION_OUT_DURATION = 150;

export default function SwipeCard({
  // Ícone Lucide (componente, não string): ex. icon={Wallet}.
  icon = Circle,
  iconColor = "#333",
  tint = "#f4f5f7",
  title = "",
  subtitle = "",
  value = "",
  valueVariant,
  colorValueBySign = false,
  actions = [],
  open = false,
  onOpenChange,
  onPress,
  hasReceipt = false,
  canEdit = false,
  // Histórico: ao tocar, além de abrir as ações, mostra o texto todo
  // e anima o ícone (sobe e some) — ver `expandAnim` abaixo.
  expandOnPress = false,
  // Ações em vertical (Histórico): os botões empilham, um em cima do
  // outro, em tamanho fixo — em vez de lado a lado esticando com a
  // altura do card. Nas outras telas continua lado a lado.
  actionsVertical = false,
}) {
  const { colors } = useTheme();
  const { hideValues } = usePreferences();

  const [expanded, setExpanded] = useState(false);

  const muted = colors.muted;
  const text = colors.text;

  const count = Array.isArray(actions) ? actions.length : 0;
  // Um valor de animação por botão de ação (0 = escondido, 1 =
  // visível). Recriado se a quantidade de ações mudar.
  const actionAnims = useMemo(
    () => Array.from({ length: count }, () => new Animated.Value(0)),
    [count]
  );
  // Largura da faixa de ações: na vertical é uma coluna só (um botão
  // de largura), qualquer que seja o número de ações; na horizontal é
  // um botão de largura por ação. Sem ações, a faixa não existe.
  const maxOpen =
    count === 0 ? 0 : actionsVertical ? ACTION_WIDTH : count * ACTION_WIDTH;
  const Icon = icon || Circle;

  // Quanto o card está aberto (0 = fechado, maxOpen = aberto).
  // O valor NÃO translada o card: ele vira `marginRight` do card,
  // então o card estreita a partir da direita e a borda esquerda
  // fica fixa no padding horizontal da lista — o texto, o valor e
  // os selos nunca saem da tela. O `translateX` antigo deslizava o
  // card inteiro para a esquerda (borda em x=14-maxOpen) e o início
  // do texto sumia da tela quando havia ações.
  const openAnim = useRef(new Animated.Value(0)).current;
  const startOpen = useRef(0);

  // Animação do ícone no modo expandOnPress: 0 = ícone visível,
  // 1 = ícone escondido (sobe e some) e o texto vai para o início.
  // O ícone some junto com o CARD (fase 1), não com o texto (fase 2):
  // a largura dele animando (40→0) só desloca o texto para a esquerda
  // enquanto o texto está recolhido (1 linha + reticências) — não o
  // re-quebra. Ele some também quando o texto expande por long-press
  // (card fechado), como antes.
  const expandAnim = useRef(new Animated.Value(0)).current;

  // Long-press pede só o texto, sem abrir as ações: o `open` que
  // ele avisa ao pai serve só para fechar os outros cards. O efeito
  // do `open` consome este sinal (uma vez) e não abre as ações.
  const expandOnlyRef = useRef(false);

  // Fade do valor na linha nova (ver o `valueRow` abaixo): quando o
  // texto expande, o valor some da linha do título e surge na linha
  // de baixo — sem o fade ele teleportava, porque o LayoutAnimation
  // anima a altura do card, não a troca de lugar do valor.
  const valueAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const hideIcon = expandOnPress ? open || expanded : expanded;
    Animated.timing(expandAnim, {
      toValue: hideIcon ? 1 : 0,
      // Mesma duração do card: ícone e card se movem juntos.
      duration: OPEN_ANIM_DURATION,
      useNativeDriver: false,
    }).start();
  }, [expanded, expandOnPress, open, expandAnim]);

  // O valor na linha nova surge com fade (opacidade + leve subida),
  // no mesmo ritmo do LayoutAnimation que cresce o card — a descida
  // acompanha o movimento em vez de aparecer de uma vez. Ao recolher
  // a linha desmonta, então o valor volta a 0 sem animação.
  useEffect(() => {
    if (expanded) {
      Animated.timing(valueAnim, {
        toValue: 1,
        duration: 500,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    } else {
      valueAnim.setValue(0);
    }
  }, [expanded, valueAnim]);

  // Fechado pelo pai (ex.: outro card aberto): recolhe o texto ANTES
  // do card alargar. É um efeito de layout (roda antes da pintura):
  // se o recolhimento ficasse no efeito comum, ele chegava um quadro
  // depois do alargamento já ter começado e o texto re-quebrava no
  // meio do movimento — era por isso que fechar o card tocando em
  // OUTRO parecia duro, enquanto fechar tocando nele mesmo (o
  // `closeCard()` recolhe no mesmo toque, antes de animar) era suave.
  // Agora os dois fecham do mesmo jeito: texto recolhe com o card
  // ainda estreito, só depois o card alarga.
  useLayoutEffect(() => {
    if (!open && expandOnPress) setExpanded(false);
  }, [open, expandOnPress]);

  // Botões de ação surgem um após o outro, depois de todo o
  // movimento do card (e do texto expandir, quando há texto para
  // expandir) — são os últimos a aparecer, como o ícone é o primeiro
  // a sumir.
  function showActions() {
    if (actionAnims.length === 0) return;
    const delay = expandOnPress ? ACTION_IN_DELAY : 0;
    Animated.stagger(
      ACTION_STAGGER,
      actionAnims.map((anim) =>
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(anim, {
            toValue: 1,
            duration: ACTION_IN_DURATION,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ])
      )
    ).start();
  }

  // No fechamento os botões somem juntos e rápido, antes do card
  // alargar — sem esperar o movimento terminar.
  function hideActions() {
    if (actionAnims.length === 0) return;
    Animated.parallel(
      actionAnims.map((anim) =>
        Animated.timing(anim, {
          toValue: 0,
          duration: ACTION_OUT_DURATION,
          useNativeDriver: true,
        })
      )
    ).start();
  }

  useEffect(() => {
    // Sinal do long-press (ver `toggleExpandNotes`): só o texto,
    // sem as ações. É consumido aqui — a próxima abertura por toque
    // já o encontra limpo, e um fechamento também o consome.
    const expandOnly = expandOnlyRef.current;
    expandOnlyRef.current = false;
    if (!open) hideActions();
    Animated.timing(openAnim, {
      toValue: open && maxOpen > 0 && !expandOnly ? maxOpen : 0,
      duration: OPEN_ANIM_DURATION,
      easing: Easing.out(Easing.cubic),
      // marginRight é layout: sem native driver.
      useNativeDriver: false,
    }).start(({ finished }) => {
      // Fase 2 da abertura: só com o card na largura final e o
      // movimento terminado o texto completo surge — de uma vez, sem
      // re-quebrar quadro a quadro enquanto o card estreita (era esse
      // reflow gradual que tremia na tela). A altura cresce com
      // LayoutAnimation (nativo) e a largura já está fixa, então nada
      // re-quebra. O mesmo `setExpanded(true)` move o valor para a
      // linha de baixo e esconde os selos (ver o `center` abaixo) —
      // tudo no mesmo movimento, coberto pelo mesmo LayoutAnimation.
      // O callback mora NESTA animação (e não na do `openCard()`):
      // começar uma animação nova no mesmo valor para a anterior —
      // então esta, que começa por último, é a que termina; a do
      // `openCard()` é interrompida com finished=false.
      if (finished && open && expandOnPress) {
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        setExpanded(true);
      }
      // Os botões são os últimos a aparecer: só depois do card
      // terminar de estreitar. No long-press (expandOnly) as ações
      // não abrem, então os botões ficam escondidos.
      if (finished && open && !expandOnly) showActions();
    });
  }, [open, maxOpen, openAnim, expandOnPress]);

  function closeCard() {
    onOpenChange?.(false);
    // Ordem inversa da abertura: primeiro o texto recolhe (um único
    // salto, com o card ainda estreito) e só depois o card alarga —
    // o setState é processado antes do primeiro quadro da animação.
    if (expandOnPress) setExpanded(false);
    Animated.timing(openAnim, {
      toValue: 0,
      duration: OPEN_ANIM_DURATION,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }

  function openCard() {
    if (maxOpen <= 0) {
      onPress?.();
      return;
    }
    onOpenChange?.(true);
    // A abertura é guiada pelo efeito do `open` (uma só animação, sem
    // duplicar a daqui com a do efeito). Só anima na hora quando já
    // estava aberto (ex.: soltou o arrastar com o card aberto),
    // porque aí o `open` não muda e o efeito não roda.
    if (open) {
      Animated.timing(openAnim, {
        toValue: maxOpen,
        duration: OPEN_ANIM_DURATION,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }).start();
    }
  }

  function toggle() {
    if (expandOnPress) {
      // Toque no Histórico: abre as ações e mostra o texto todo, em
      // DUAS FASES — fase 1: o card estreita e o ícone some, com o
      // texto ainda recolhido; fase 2: só quando o card terminar de
      // estreitar (efeito do `open`), o texto completo surge. Outro
      // toque fecha tudo de volta, na ordem inversa.
      // Fecha quando o card está aberto OU quando só o texto está
      // expandido (long-press): o toque depois do long-press recolhe
      // o texto, como antes.
      if (open || expanded) {
        closeCard();
        return;
      }
      if (maxOpen <= 0) {
        // Sem ações o card não se move: o texto expande na hora, na
        // largura que já é a final — não há fase 1 para esperar. Mas
        // o pai precisa saber: sem avisar, o card que estava aberto
        // não fecha (é o caso dos caixinhas e dos registros sem
        // recibo e sem edição — todos sem ações). O `open` que chega
        // ao pai não abre nada aqui (maxOpen é 0).
        onOpenChange?.(true);
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        setExpanded(true);
        onPress?.();
        return;
      }
      openCard();
      return;
    }
    if (open) closeCard();
    else openCard();
  }

  function toggleExpandNotes() {
    if (!subtitle && typeof title !== "string") return;
    // No Histórico o long-press também seleciona o card: avisa o pai
    // para fechar os outros (sem isso o texto expandido por
    // long-press ficava aberto junto com outro card). Ao expandir,
    // o sinal `expandOnly` impede que as ações abram junto; ao
    // recolher, o pai limpa a seleção. Fora do Histórico
    // (expandOnPress desligado) nada muda: o long-press só expande
    // o texto, como antes.
    const next = !expanded;
    if (expandOnPress) {
      if (next) expandOnlyRef.current = true;
      onOpenChange?.(next);
    }
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpanded(next);
  }

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) =>
        Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderGrant: () => {
        openAnim.stopAnimation((v) => {
          startOpen.current = v;
        });
      },
      onPanResponderMove: (_, g) => {
        if (maxOpen <= 0) return;
        // Arrastar para a esquerda (dx negativo) abre: a borda
        // direita do card acompanha o dedo; a esquerda fica fixa.
        let next = startOpen.current - g.dx;
        if (next < 0) next = 0;
        if (next > maxOpen) next = maxOpen;
        openAnim.setValue(next);
      },
      onPanResponderRelease: (_, g) => {
        if (maxOpen <= 0) return;
        const current = startOpen.current - g.dx;
        const shouldOpen =
          current > OPEN_THRESHOLD || (open && current > maxOpen / 2);
        if (shouldOpen) openCard();
        else closeCard();
      },
    })
  ).current;

  function renderValue() {
    if (isValidElement(value)) return value;

    if (hideValues) {
      return <HiddenValue size="medium" style={{ alignSelf: "center" }} />;
    }

    const valueAsNumber =
      typeof value === "number"
        ? value
        : valueVariant
        ? Number(String(value).replace(",", "."))
        : NaN;

    if (Number.isFinite(valueAsNumber)) {
      return (
        <FormattedValue
          value={valueAsNumber}
          variant={valueVariant || "sign"}
          colorBySign={colorValueBySign}
          appTextProps={{ variant: "medium", numberOfLines: 1 }}
          style={[styles.value, { color: text }]}
        />
      );
    }

    return (
      <AppText
        variant="medium"
        style={[styles.value, { color: text }]}
        numberOfLines={1}
      >
        {value}
      </AppText>
    );
  }

  // O valor só ocupa a linha nova quando há algo para mostrar
  // (elemento, valores ocultos ou texto/número não vazio) — sem isso
  // um card expandido sem valor ganharia uma linha vazia.
  const hasValueToShow =
    isValidElement(value) ||
    hideValues ||
    (typeof value === "number"
      ? true
      : typeof value === "string"
      ? value.trim() !== ""
      : value != null);

  return (
    <View style={styles.wrap}>
      {count > 0 && (
        <View style={[styles.actionsContainer, { width: maxOpen }]}>
          <View
            style={[
              styles.actionsBehind,
              actionsVertical && styles.actionsBehindVertical,
            ]}
          >
            {actions.map((a, index) => {
              // Ícone Lucide da ação (componente, não string).
              const ActionIcon = a.icon || Ellipsis;
              const anim = actionAnims[index];
              return (
                <Animated.View
                  key={a.key || `action-${index}`}
                  style={[
                    // Na horizontal o botão tem altura em %: o
                    // embrulho precisa da altura cheia para a %
                    // resolver; na vertical o botão é 48×48 fixo.
                    !actionsVertical && {
                      height: "100%",
                      justifyContent: "center",
                    },
                    {
                      opacity: anim,
                      transform: [
                        {
                          scale: anim.interpolate({
                            inputRange: [0, 1],
                            outputRange: [0.9, 1],
                          }),
                        },
                      ],
                    },
                  ]}
                >
                  <TouchableOpacity
                    style={[
                      styles.actionButton,
                      { backgroundColor: a.backgroundColor || "#666" },
                      actionsVertical && styles.actionButtonVertical,
                    ]}
                    onPress={() => {
                      closeCard();
                      a.onPress?.();
                    }}
                    activeOpacity={0.85}
                  >
                    <ActionIcon size={13} color="#fff" strokeWidth={1.75} />
                    {!!a.label && (
                      <AppText
                        variant="medium"
                        style={styles.actionLabel}
                        numberOfLines={1}
                      >
                        {a.label}
                      </AppText>
                    )}
                  </TouchableOpacity>
                </Animated.View>
              );
            })}
          </View>
        </View>
      )}

      <Animated.View
        style={[
          styles.card,
          // O card estreita a partir da direita (`openAnim` vira
          // margem direita): a borda esquerda não se move e o texto
          // fica sempre à mostra, mesmo com ações abertas.
          { marginRight: openAnim, backgroundColor: colors.card },
        ]}
        {...panResponder.panHandlers}
      >
        <Pressable
          onPress={toggle}
          onLongPress={toggleExpandNotes}
          delayLongPress={260}
          style={styles.cardInner}
        >
          <Animated.View
            style={[
              styles.iconCircle,
              { backgroundColor: tint },
              {
                // No modo expandOnPress, ao expandir o texto o ícone
                // sobe e some, e o espaço dele some junto — o texto
                // vai para o início (left) do componente.
                opacity: expandAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [1, 0],
                }),
                transform: [
                  {
                    translateY: expandAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0, -14],
                    }),
                  },
                ],
                width: expandAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [40, 0],
                }),
                marginRight: expandAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [12, 0],
                }),
                overflow: "hidden",
              },
            ]}
          >
            <Icon size={13} color={iconColor} strokeWidth={1.75} />
          </Animated.View>

          <View style={styles.center}>
            <View style={styles.titleRow}>
              <AppText
                variant="medium"
                style={[styles.title, { color: text }]}
                numberOfLines={expanded ? undefined : 1}
              >
                {title}
              </AppText>
              {/* Recolhido: o valor fica à direita do título.
                  Expandido: ele desce para a linha nova abaixo do
                  subtítulo (ver `valueRow` abaixo). */}
              {!expanded && renderValue()}
            </View>

            <View style={styles.subRow}>
              <AppText
                variant="light"
                style={[styles.subtitle, { color: muted }]}
                numberOfLines={expanded ? undefined : 1}
                ellipsizeMode="tail"
              >
                {subtitle}
              </AppText>
              {/* Recolhido: os selos ficam à direita do subtítulo.
                  Expandido: nenhum ícone aparece no card — o ícone
                  principal já some na fase 1 — e o texto ocupa a
                  linha toda. Os botões de ação (Recibo/Editar)
                  continuam na área de ações, atrás do card. */}
              {!expanded && (
                <View style={styles.badges}>
                  {hasReceipt && (
                    <Paperclip
                      size={12}
                      color={muted}
                      style={styles.badgeIcon}
                      strokeWidth={1.75}
                    />
                  )}
                  {canEdit && (
                    <Pencil
                      size={12}
                      color={muted}
                      style={styles.badgeIcon}
                      strokeWidth={1.75}
                    />
                  )}
                </View>
              )}
            </View>


            {expanded && hasValueToShow && (
              <Animated.View
                style={[
                  styles.valueRow,
                  {
                    opacity: valueAnim,
                    transform: [
                      {
                        translateY: valueAnim.interpolate({
                          inputRange: [0, 1],
                          outputRange: [-6, 0],
                        }),
                      },
                    ],
                  },
                ]}
              >
                {renderValue()}
              </Animated.View>
            )}
          </View>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: "relative",
    marginBottom: 0,
    overflow: "hidden",
    borderRadius: 18,
  },
  actionsContainer: {
    position: "absolute",
    right: 0,
    top: 0,
    bottom: 0,
    borderRadius: 21,
    overflow: "hidden",
    justifyContent: "center",
  },
  actionsBehind: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    height: "100%",
    paddingHorizontal: 4,
    gap: 4,
  },
  // Ações em vertical: os botões empilham alinhados no topo da
  // faixa, um em cima do outro, com espaço entre eles. Sem fundo
  // cinza atrás: a faixa é transparente e fica da cor do fundo.
  actionsBehindVertical: {
    flexDirection: "column",
    justifyContent: "flex-start",
    paddingVertical: 4,
    gap: 8,
  },
  actionButton: {
    width: ACTION_WIDTH - 8,
    height: "80%",
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 2,
  },
  // Botão de ação vertical: tamanho fixo (48×48) — não estica com a
  // altura do card quando o texto expande.
  actionButtonVertical: {
    width: 48,
    height: 48,
  },
  actionLabel: {
    marginTop: 2,
    fontSize: 10,
    color: "#fff",
  },
  card: {
    borderRadius: 21,
    paddingHorizontal: 6,
    overflow: "hidden",
  },
  cardInner: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 17,
    paddingHorizontal: 12,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  center: {
    flex: 1,
    minWidth: 0,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  title: {
    flex: 1,
    fontSize: 14.5,
  },
  value: {
    fontSize: 13,
  },
  subRow: {
    marginTop: 2,
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 21,
  },
  subtitle: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
  },
  // Linha nova do valor quando expandido: abaixo do subtítulo,
  // alinhada ao início da linha.
  valueRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-start",
    marginTop: 4,
  },
  badges: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 4,
    minHeight: 16,
    minWidth: 50,
  },
  badgeIcon: {
    marginTop: 1,
  },
});