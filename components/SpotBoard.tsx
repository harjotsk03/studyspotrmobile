import { BlurView } from "expo-blur";
import * as Haptics from "expo-haptics";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import {
  ArrowUpRight,
  Clock,
  Coffee,
  Lock,
  MapPin,
  Maximize2,
  Navigation,
  Presentation,
  Star,
  Users,
  Wifi,
  X,
  Zap,
} from "lucide-react-native";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Colors } from "../constants/Colors";
import { Fonts } from "../constants/Fonts";
import type { StudySpot } from "../context/SpotsContext";
import { calculateDistanceKm } from "../utils/calculateDistanceKm";
import { formatDistance } from "../utils/formatDistance";
import { getSpotCoordinates } from "../utils/getSpotCoordinates";
import { getSpotDescription } from "../utils/getSpotDescription";
import { getSpotTitle } from "../utils/getSpotTitle";
import { isSpotAlwaysOpen, isSpotOpenNow } from "../utils/spotHours";
import { toNumber } from "../utils/toNumber";
import Button from "./Button";

type LatLng = { latitude: number; longitude: number };

type SpotBoardProps = {
  spots: StudySpot[];
  userLocation: LatLng | null;
  bottomInset: number;
  refreshing: boolean;
  onRefresh: () => void;
  onOpenSpot: (spot: StudySpot) => void;
  emptyLabel: string;
};

const GAP = 12;
const SIDE = 16;
// Height / width ratios. Picked per spot from its id so a card keeps the
// same shape between refreshes instead of reshuffling the whole board.
const ASPECTS = [1.32, 1.08, 1.55, 1.22, 1.42, 1.15];
// Fallback tiles for spots with no photo yet.
const FALLBACKS: [string, string][] = [
  ["#1A61A8", "#4F8FD1"],
  ["#FF9900", "#FFC266"],
  ["#191919", "#3A3A3A"],
  ["#2E7D6B", "#6BB7A3"],
  ["#6B4FA8", "#A58BD6"],
];

function hashId(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function distanceLabelFor(spot: StudySpot, userLocation: LatLng | null) {
  const coords = getSpotCoordinates(spot);
  if (!coords || !userLocation) return null;
  return formatDistance(calculateDistanceKm(userLocation, coords));
}

function ratingFor(spot: StudySpot) {
  const r = toNumber(spot.rating);
  return r && r > 0 ? r.toFixed(1) : null;
}

function amenitiesFor(spot: StudySpot) {
  const list: { label: string; Icon: typeof Wifi }[] = [];
  if (spot.wifi_available) list.push({ label: "Wi-Fi", Icon: Wifi });
  if (spot.outlets_available) list.push({ label: "Outlets", Icon: Zap });
  if (spot.food_drink_allowed) list.push({ label: "Food & drinks", Icon: Coffee });
  if (spot.whiteboards_available) list.push({ label: "Whiteboards", Icon: Presentation });
  if (spot.group_work_friendly) list.push({ label: "Group friendly", Icon: Users });
  return list;
}

// ── Board tile ──────────────────────────────────────────────────────────

type TileProps = {
  spot: StudySpot;
  index: number;
  width: number;
  distanceLabel: string | null;
  onPress: (spot: StudySpot) => void;
};

const BoardTile = memo(function BoardTile({ spot, index, width, distanceLabel, onPress }: TileProps) {
  const h = hashId(spot.id);
  const height = Math.round(width * ASPECTS[h % ASPECTS.length]);
  const title = getSpotTitle(spot);
  const rating = ratingFor(spot);
  const isPrivate = spot.access_type === "private";
  const [fallbackFrom, fallbackTo] = FALLBACKS[h % FALLBACKS.length];
  const [imageFailed, setImageFailed] = useState(false);
  const hasPhoto = Boolean(spot.image_url) && !imageFailed;

  const enter = useRef(new Animated.Value(0)).current;
  const float = useRef(new Animated.Value(0)).current;
  const press = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    // Staggered drop-in, then a slow bob so the board feels like it's
    // floating. Each tile gets its own tempo so they never move in sync.
    const intro = Animated.timing(enter, {
      toValue: 1,
      duration: 520,
      delay: Math.min(index, 14) * 55,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    const period = 2600 + (h % 7) * 220;
    const bob = Animated.loop(
      Animated.sequence([
        Animated.timing(float, {
          toValue: 1,
          duration: period,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(float, {
          toValue: 0,
          duration: period,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    intro.start(() => bob.start());
    return () => {
      intro.stop();
      bob.stop();
    };
  }, [enter, float, h, index]);

  const springPress = (to: number) =>
    Animated.spring(press, { toValue: to, useNativeDriver: true, speed: 40, bounciness: 6 }).start();

  const bobRange = h % 2 === 0 ? [-3, 3] : [3, -3];

  return (
    <Animated.View
      style={[
        styles.tileShadow,
        {
          width,
          height,
          opacity: enter,
          transform: [
            { translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [22, 0] }) },
            { translateY: float.interpolate({ inputRange: [0, 1], outputRange: bobRange }) },
            { scale: Animated.multiply(press, enter.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] })) },
          ],
        },
      ]}
    >
      <Pressable
        style={styles.tile}
        onPress={() => onPress(spot)}
        onPressIn={() => springPress(0.96)}
        onPressOut={() => springPress(1)}
        accessibilityRole="button"
        accessibilityLabel={`${title}${distanceLabel ? `, ${distanceLabel}` : ""}`}
      >
        {hasPhoto ? (
          <Image
            source={{ uri: spot.image_url }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={280}
            cachePolicy="memory-disk"
            onError={() => setImageFailed(true)}
          />
        ) : (
          <LinearGradient
            colors={[fallbackFrom, fallbackTo]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[StyleSheet.absoluteFill, styles.fallback]}
          >
            <Text style={styles.fallbackInitial}>{title.trim().charAt(0).toUpperCase() || "S"}</Text>
          </LinearGradient>
        )}

        <LinearGradient
          colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.08)", "rgba(0,0,0,0.62)"]}
          locations={[0.35, 0.55, 1]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />

        {rating || isPrivate ? (
          <View style={styles.tileBadges}>
            {rating ? (
              <View style={styles.glassPill}>
                <Star size={11} color={Colors.accent} fill={Colors.accent} strokeWidth={2} />
                <Text style={styles.glassPillText}>{rating}</Text>
              </View>
            ) : null}
            {isPrivate ? (
              <View style={styles.glassPill}>
                <Lock size={11} color={Colors.dark} strokeWidth={2.4} />
              </View>
            ) : null}
          </View>
        ) : null}

        <View style={styles.tileFooter} pointerEvents="none">
          <Text style={styles.tileTitle} numberOfLines={2}>
            {title}
          </Text>
          {distanceLabel ? (
            <View style={styles.tileMetaRow}>
              <MapPin size={11} color="rgba(255,255,255,0.9)" strokeWidth={2.4} />
              <Text style={styles.tileMeta}>{distanceLabel}</Text>
            </View>
          ) : null}
        </View>
      </Pressable>
    </Animated.View>
  );
});

// ── Peek card (the pop-out) ─────────────────────────────────────────────

type PeekProps = {
  spot: StudySpot | null;
  userLocation: LatLng | null;
  onClose: () => void;
  onExpand: (spot: StudySpot) => void;
};

function MetaChip({ icon, label, tone = "default" }: { icon: ReactNode; label: string; tone?: "default" | "good" | "muted" }) {
  return (
    <View style={[styles.metaChip, tone === "good" && styles.metaChipGood, tone === "muted" && styles.metaChipMuted]}>
      {icon}
      <Text style={[styles.metaChipText, tone === "good" && styles.metaChipTextGood]}>{label}</Text>
    </View>
  );
}

function SpotPeek({ spot, userLocation, onClose, onExpand }: PeekProps) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const anim = useRef(new Animated.Value(0)).current;
  // Keep the last spot around while the card animates out.
  const [shown, setShown] = useState<StudySpot | null>(spot);
  const closingRef = useRef(false);

  useEffect(() => {
    if (spot) {
      closingRef.current = false;
      setShown(spot);
      anim.setValue(0);
      Animated.spring(anim, { toValue: 1, useNativeDriver: true, speed: 14, bounciness: 7 }).start();
    }
  }, [anim, spot]);

  const animateOut = useCallback(
    (after?: () => void) => {
      if (closingRef.current) return;
      closingRef.current = true;
      Animated.timing(anim, {
        toValue: 0,
        duration: 190,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(() => {
        setShown(null);
        onClose();
        after?.();
      });
    },
    [anim, onClose],
  );

  if (!shown) return null;

  const title = getSpotTitle(shown);
  const address = typeof shown.address === "string" ? shown.address.trim() : "";
  const distance = distanceLabelFor(shown, userLocation);
  const rating = ratingFor(shown);
  const ratingCount = toNumber(shown.rating_count);
  const openNow = isSpotOpenNow(shown);
  const alwaysOpen = isSpotAlwaysOpen(shown);
  const amenities = amenitiesFor(shown);
  const description = getSpotDescription(shown);
  const isPrivate = shown.access_type === "private";
  const cardWidth = Math.min(width - 32, 440);
  const h = hashId(shown.id);
  const [fallbackFrom, fallbackTo] = FALLBACKS[h % FALLBACKS.length];

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={() => animateOut()}>
      <View style={styles.peekRoot}>
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: anim }]}>
          <BlurView
            intensity={40}
            tint="dark"
            experimentalBlurMethod={Platform.OS === "android" ? "dimezisBlurView" : undefined}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.peekTint} />
        </Animated.View>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => animateOut()} accessibilityLabel="Close" />

        <Animated.View
          style={[
            styles.peekCard,
            {
              width: cardWidth,
              marginTop: insets.top,
              opacity: anim.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }),
              transform: [
                { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [36, 0] }) },
                { scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] }) },
              ],
            },
          ]}
        >
          <Pressable onPress={() => animateOut(() => onExpand(shown))} style={styles.peekHero}>
            {shown.image_url ? (
              <Image
                source={{ uri: shown.image_url }}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
                transition={200}
                cachePolicy="memory-disk"
              />
            ) : (
              <LinearGradient
                colors={[fallbackFrom, fallbackTo]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={[StyleSheet.absoluteFill, styles.fallback]}
              >
                <Text style={[styles.fallbackInitial, { fontSize: 72 }]}>{title.trim().charAt(0).toUpperCase() || "S"}</Text>
              </LinearGradient>
            )}
            <LinearGradient
              colors={["rgba(0,0,0,0.28)", "rgba(0,0,0,0)", "rgba(0,0,0,0)"]}
              locations={[0, 0.35, 1]}
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            />
          </Pressable>

          <Pressable
            style={[styles.heroButton, { left: 12 }]}
            onPress={() => animateOut()}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <X size={18} color={Colors.dark} strokeWidth={2.6} />
          </Pressable>
          <Pressable
            style={[styles.heroButton, { right: 12 }]}
            onPress={() => animateOut(() => onExpand(shown))}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Open full spot"
          >
            <Maximize2 size={17} color={Colors.dark} strokeWidth={2.6} />
          </Pressable>

          <View style={styles.peekBody}>
            <Text style={styles.peekTitle} numberOfLines={2}>
              {title}
            </Text>
            {address ? (
              <View style={styles.peekAddressRow}>
                <MapPin size={14} color="#7A7A7A" strokeWidth={2.2} />
                <Text style={styles.peekAddress} numberOfLines={2}>
                  {address}
                </Text>
              </View>
            ) : null}

            <View style={styles.metaRow}>
              {distance ? (
                <MetaChip icon={<Navigation size={12} color={Colors.primary} strokeWidth={2.6} />} label={distance} />
              ) : null}
              {rating ? (
                <MetaChip
                  icon={<Star size={12} color={Colors.accent} fill={Colors.accent} strokeWidth={2} />}
                  label={ratingCount && ratingCount > 0 ? `${rating} (${Math.round(ratingCount)})` : rating}
                />
              ) : null}
              {openNow !== null ? (
                <MetaChip
                  icon={<Clock size={12} color={openNow ? "#1E7A4F" : "#8A8A8A"} strokeWidth={2.6} />}
                  label={alwaysOpen ? "Open 24h" : openNow ? "Open now" : "Closed"}
                  tone={openNow ? "good" : "muted"}
                />
              ) : null}
              {isPrivate ? (
                <MetaChip icon={<Lock size={12} color={Colors.dark} strokeWidth={2.6} />} label="Private" tone="muted" />
              ) : null}
            </View>

            {description ? (
              <Text style={styles.peekDescription} numberOfLines={3}>
                {description}
              </Text>
            ) : null}

            {amenities.length > 0 ? (
              <View style={styles.amenityRow}>
                {amenities.map(({ label, Icon }) => (
                  <View key={label} style={styles.amenityChip}>
                    <Icon size={13} color={Colors.dark} strokeWidth={2.2} />
                    <Text style={styles.amenityText}>{label}</Text>
                  </View>
                ))}
              </View>
            ) : null}

            <Button
              label="Open spot"
              variant="default"
              fullWidth
              icon={<ArrowUpRight size={16} color="#ffffff" strokeWidth={2.6} />}
              onPress={() => animateOut(() => onExpand(shown))}
            />
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

// ── Board ───────────────────────────────────────────────────────────────

export default function SpotBoard({
  spots,
  userLocation,
  bottomInset,
  refreshing,
  onRefresh,
  onOpenSpot,
  emptyLabel,
}: SpotBoardProps) {
  const { width } = useWindowDimensions();
  const [selected, setSelected] = useState<StudySpot | null>(null);
  const columnWidth = Math.floor((width - SIDE * 2 - GAP) / 2);

  // Masonry: drop each spot into whichever column is currently shorter.
  const columns = useMemo(() => {
    const cols: { spot: StudySpot; index: number }[][] = [[], []];
    const heights = [0, 0];
    spots.forEach((spot, index) => {
      const h = Math.round(columnWidth * ASPECTS[hashId(spot.id) % ASPECTS.length]);
      const target = heights[0] <= heights[1] ? 0 : 1;
      cols[target].push({ spot, index });
      heights[target] += h + GAP;
    });
    return cols;
  }, [columnWidth, spots]);

  const handleTilePress = useCallback((spot: StudySpot) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setSelected(spot);
  }, []);

  const handleClose = useCallback(() => setSelected(null), []);

  return (
    <>
      <ScrollView
        contentContainerStyle={[styles.boardContent, { paddingBottom: bottomInset }]}
        showsVerticalScrollIndicator={false}
        keyboardDismissMode="on-drag"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={Colors.primary}
            colors={[Colors.primary]}
          />
        }
      >
        {spots.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyText}>{emptyLabel}</Text>
          </View>
        ) : (
          <View style={styles.columns}>
            {columns.map((col, ci) => (
              <View key={ci} style={[styles.column, { width: columnWidth }, ci === 1 && styles.columnOffset]}>
                {col.map(({ spot, index }) => (
                  <BoardTile
                    key={spot.id}
                    spot={spot}
                    index={index}
                    width={columnWidth}
                    distanceLabel={distanceLabelFor(spot, userLocation)}
                    onPress={handleTilePress}
                  />
                ))}
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      <SpotPeek spot={selected} userLocation={userLocation} onClose={handleClose} onExpand={onOpenSpot} />
    </>
  );
}

const styles = StyleSheet.create({
  boardContent: {
    paddingHorizontal: SIDE,
    paddingTop: 10,
  },
  columns: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
  },
  column: {
    gap: GAP + 2,
  },
  // Nudge the right column down a touch so the rows never line up —
  // that offset is most of what makes it read as a board, not a grid.
  columnOffset: {
    paddingTop: 28,
  },
  tileShadow: {
    borderRadius: 22,
    backgroundColor: "#EDEDED",
    shadowColor: "#191919",
    shadowOpacity: 0.14,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 10 },
    elevation: 5,
  },
  tile: {
    flex: 1,
    borderRadius: 22,
    overflow: "hidden",
  },
  fallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  fallbackInitial: {
    fontFamily: Fonts.gabarito.black,
    fontSize: 54,
    color: "rgba(255,255,255,0.32)",
  },
  tileBadges: {
    position: "absolute",
    top: 10,
    left: 10,
    flexDirection: "row",
    gap: 6,
  },
  glassPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.88)",
  },
  glassPillText: {
    fontFamily: Fonts.gabarito.semiBold,
    fontSize: 12,
    color: Colors.dark,
  },
  tileFooter: {
    position: "absolute",
    left: 12,
    right: 12,
    bottom: 12,
    gap: 4,
  },
  tileTitle: {
    fontFamily: Fonts.gabarito.semiBold,
    fontSize: 15,
    lineHeight: 18,
    color: "#ffffff",
    textShadowColor: "rgba(0,0,0,0.25)",
    textShadowRadius: 6,
  },
  tileMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  tileMeta: {
    fontFamily: Fonts.instrument.medium,
    fontSize: 12,
    color: "rgba(255,255,255,0.9)",
  },
  empty: {
    paddingTop: 40,
    alignItems: "center",
  },
  emptyText: {
    textAlign: "center",
    fontSize: 15,
    lineHeight: 22,
    color: "#666",
    fontFamily: Fonts.instrument.regular,
  },
  // Peek
  peekRoot: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  peekTint: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(12,12,12,0.28)",
  },
  peekCard: {
    backgroundColor: "#ffffff",
    borderRadius: 28,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOpacity: 0.3,
    shadowRadius: 30,
    shadowOffset: { width: 0, height: 18 },
    elevation: 16,
  },
  peekHero: {
    height: 230,
    backgroundColor: "#EDEDED",
  },
  heroButton: {
    position: "absolute",
    top: 12,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.92)",
  },
  peekBody: {
    padding: 18,
    gap: 12,
  },
  peekTitle: {
    fontFamily: Fonts.gabarito.bold,
    fontSize: 23,
    lineHeight: 27,
    color: Colors.dark,
  },
  peekAddressRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    marginTop: -4,
  },
  peekAddress: {
    flex: 1,
    fontFamily: Fonts.instrument.regular,
    fontSize: 14,
    lineHeight: 19,
    color: "#6F6F6F",
  },
  metaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  metaChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "#EEF4FB",
  },
  metaChipGood: {
    backgroundColor: "#E7F5EE",
  },
  metaChipMuted: {
    backgroundColor: "#F2F2F2",
  },
  metaChipText: {
    fontFamily: Fonts.gabarito.medium,
    fontSize: 12.5,
    color: Colors.dark,
  },
  metaChipTextGood: {
    color: "#1E7A4F",
  },
  peekDescription: {
    fontFamily: Fonts.instrument.regular,
    fontSize: 14,
    lineHeight: 20,
    color: "#3D3D3D",
  },
  amenityRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  amenityChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#E6E6E6",
  },
  amenityText: {
    fontFamily: Fonts.instrument.medium,
    fontSize: 12,
    color: Colors.dark,
  },
});
