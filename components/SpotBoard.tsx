import { BlurView } from "expo-blur";
import * as Haptics from "expo-haptics";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import {
  ArrowRight,
  Clock,
  Coffee,
  ImagePlus,
  Lock,
  MapPin,
  MessageSquarePlus,
  Navigation,
  Presentation,
  Send,
  Star,
  Users,
  Wifi,
  X,
  Zap,
} from "lucide-react-native";
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from "react";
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
import { getSpotTitle } from "../utils/getSpotTitle";
import { spotCoverUrl } from "../utils/spotCover";
import { isSpotAlwaysOpen, isSpotOpenNow } from "../utils/spotHours";
import { toNumber } from "../utils/toNumber";
import Button from "./Button";

type LatLng = { latitude: number; longitude: number };
type Rect = { x: number; y: number; width: number; height: number };

type SpotBoardProps = {
  spots: StudySpot[];
  userLocation: LatLng | null;
  bottomInset: number;
  refreshing: boolean;
  onRefresh: () => void;
  onOpenSpot: (spot: StudySpot) => void;
  onShareSpot: (spot: StudySpot) => void;
  onReviewSpot: (spot: StudySpot) => void;
  emptyLabel: string;
};

const GAP = 12;
const SIDE = 16;
// Height / width ratios for photo tiles, from short and wide to tall. Picked
// per spot from its id so a card keeps its shape between refreshes.
const PHOTO_ASPECTS = [0.82, 1.0, 1.18, 1.36, 1.58, 1.78];
// Spots without a photo get short, quiet tiles so photos lead the board.
const EMPTY_ASPECTS = [0.8, 0.92];
// A full-width feature card opens the board and then shows up every few spots.
const FEATURE_EVERY = 7;
const FEATURE_ASPECT = 0.62;
// Soft brand-blue tiles for spots with no photo yet.
const FALLBACKS: [string, string][] = [
  ["#EAF2FB", "#D3E4F6"],
  ["#EEF4FB", "#DCE8F6"],
  ["#E6EFFA", "#CADDF3"],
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

/** A real description only. Many spots have none and older code fell back to the address. */
function tileHeightFor(spot: StudySpot, width: number) {
  const h = hashId(spot.id);
  const aspects = spotCoverUrl(spot) ? PHOTO_ASPECTS : EMPTY_ASPECTS;
  return Math.round(width * aspects[h % aspects.length]);
}

function descriptionFor(spot: StudySpot, address: string) {
  const d = typeof spot.description === "string" ? spot.description.trim() : "";
  if (!d || d === address) return "";
  return d;
}

function SpotPhoto({
  spot,
  initialSize,
  onFail,
  failed,
}: {
  spot: StudySpot;
  initialSize: number;
  onFail: () => void;
  failed: boolean;
}) {
  const [from, to] = FALLBACKS[hashId(spot.id) % FALLBACKS.length];
  const cover = spotCoverUrl(spot);
  if (cover && !failed) {
    return (
      <Image
        source={{ uri: cover }}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        transition={240}
        cachePolicy="memory-disk"
        onError={onFail}
      />
    );
  }
  return (
    <LinearGradient
      colors={[from, to]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[StyleSheet.absoluteFill, styles.fallback]}
    >
      <ImagePlus size={initialSize} color="rgba(26,97,168,0.28)" strokeWidth={1.6} />
    </LinearGradient>
  );
}

// ── Board tile ──────────────────────────────────────────────────────────

type TileProps = {
  spot: StudySpot;
  index: number;
  width: number;
  feature?: boolean;
  hidden: boolean;
  distanceLabel: string | null;
  onPress: (spot: StudySpot, origin: Rect | null) => void;
};

const BoardTile = memo(function BoardTile({
  spot,
  index,
  width,
  feature = false,
  hidden,
  distanceLabel,
  onPress,
}: TileProps) {
  const height = feature ? Math.round(width * FEATURE_ASPECT) : tileHeightFor(spot, width);
  const title = getSpotTitle(spot);
  const rating = ratingFor(spot);
  const isPrivate = spot.access_type === "private";
  const address = typeof spot.address === "string" ? spot.address.trim() : "";
  const [imageFailed, setImageFailed] = useState(false);
  const hasPhoto = Boolean(spotCoverUrl(spot)) && !imageFailed;
  const frameRef = useRef<ComponentRef<typeof View>>(null);

  const enter = useRef(new Animated.Value(0)).current;
  const press = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const intro = Animated.timing(enter, {
      toValue: 1,
      duration: 460,
      delay: Math.min(index, 12) * 45,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    intro.start();
    return () => intro.stop();
  }, [enter, index]);

  const springPress = (to: number) =>
    Animated.spring(press, { toValue: to, useNativeDriver: true, speed: 40, bounciness: 4 }).start();

  const handlePress = () => {
    const node = frameRef.current;
    if (!node) {
      onPress(spot, null);
      return;
    }
    node.measureInWindow((x, y, w, hh) => onPress(spot, { x, y, width: w, height: hh }));
  };

  const textColor = hasPhoto ? "#ffffff" : Colors.dark;
  const metaColor = hasPhoto ? "rgba(255,255,255,0.9)" : "#5F6B7A";

  return (
    <Animated.View
      style={[
        styles.tileShadow,
        !hasPhoto && styles.tileShadowSoft,
        {
          width,
          height,
          // The tile "lifts out" into the popup, so it hides while that's open.
          opacity: hidden ? 0 : enter,
          transform: [
            { translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) },
            { scale: press },
          ],
        },
      ]}
    >
      <View ref={frameRef} collapsable={false} style={styles.tileFrame}>
        <Pressable
          style={[styles.tile, feature && styles.tileFeature]}
          onPress={handlePress}
          onPressIn={() => springPress(0.97)}
          onPressOut={() => springPress(1)}
          accessibilityRole="button"
          accessibilityLabel={`${title}${distanceLabel ? `, ${distanceLabel}` : ""}`}
        >
          <SpotPhoto
            spot={spot}
            initialSize={feature ? 40 : 30}
            failed={imageFailed}
            onFail={() => setImageFailed(true)}
          />

          {hasPhoto ? (
            <LinearGradient
              colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.06)", "rgba(0,0,0,0.62)"]}
              locations={feature ? [0.3, 0.5, 1] : [0.35, 0.55, 1]}
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            />
          ) : null}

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

          <View style={[styles.tileFooter, feature && styles.tileFooterFeature]} pointerEvents="none">
            <Text
              style={[
                styles.tileTitle,
                feature && styles.tileTitleFeature,
                { color: textColor },
                !hasPhoto && styles.noShadow,
              ]}
              numberOfLines={2}
            >
              {title}
            </Text>
            {feature && address ? (
              <Text style={[styles.tileMeta, { color: metaColor }]} numberOfLines={1}>
                {address}
              </Text>
            ) : null}
            {distanceLabel ? (
              <View style={styles.tileMetaRow}>
                <MapPin size={11} color={metaColor} strokeWidth={2.4} />
                <Text style={[styles.tileMeta, { color: metaColor }]}>{distanceLabel}</Text>
              </View>
            ) : !hasPhoto ? (
              <Text style={[styles.tileMeta, { color: Colors.primary }]}>Needs a photo</Text>
            ) : null}
          </View>
        </Pressable>
      </View>
    </Animated.View>
  );
});

// ── Peek bubble ─────────────────────────────────────────────────────────

type PeekProps = {
  spot: StudySpot | null;
  origin: Rect | null;
  userLocation: LatLng | null;
  onClosed: () => void;
  onOpen: (spot: StudySpot) => void;
  onShare: (spot: StudySpot) => void;
  onReview: (spot: StudySpot) => void;
};

function MetaChip({
  icon,
  label,
  tone = "blue",
}: {
  icon: ReactNode;
  label: string;
  tone?: "blue" | "green" | "grey";
}) {
  return (
    <View style={[styles.metaChip, styles[`chip_${tone}`]]}>
      {icon}
      <Text style={[styles.metaChipText, tone === "green" && { color: "#1E7A4F" }]}>{label}</Text>
    </View>
  );
}

const HERO_HEIGHT = 216;

function SpotPeek({ spot, origin, userLocation, onClosed, onOpen, onShare, onReview }: PeekProps) {
  const { width: winW, height: winH } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const progress = useRef(new Animated.Value(0)).current;
  const [shown, setShown] = useState<{ spot: StudySpot; origin: Rect | null } | null>(null);
  const closingRef = useRef(false);
  const [heroFailed, setHeroFailed] = useState(false);

  const cardWidth = Math.min(winW - 32, 420);

  useEffect(() => {
    if (!spot) return;
    closingRef.current = false;
    setHeroFailed(false);
    setShown({ spot, origin });
    progress.setValue(0);
    // Calm spring: no wobble, just a soft settle.
    Animated.spring(progress, {
      toValue: 1,
      useNativeDriver: true,
      damping: 22,
      stiffness: 210,
      mass: 0.9,
    }).start();
  }, [origin, progress, spot]);

  const close = useCallback(
    (after?: () => void) => {
      if (closingRef.current) return;
      closingRef.current = true;
      Animated.timing(progress, {
        toValue: 0,
        duration: 260,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      }).start(() => {
        setShown(null);
        onClosed();
        after?.();
      });
    },
    [onClosed, progress],
  );

  if (!shown) return null;
  const { spot: s, origin: from } = shown;

  // The bubble grows out of the tapped tile: start at the tile's centre,
  // scaled to the tile's width, then settle in the middle of the screen.
  const cardCenterX = winW / 2;
  const cardCenterY = winH / 2 + insets.top / 2;
  const startX = from ? from.x + from.width / 2 - cardCenterX : 0;
  const startY = from ? from.y + from.height / 2 - cardCenterY : 40;
  const startScale = from ? Math.max(0.3, from.width / cardWidth) : 0.9;

  const title = getSpotTitle(s);
  const address = typeof s.address === "string" ? s.address.trim() : "";
  const distance = distanceLabelFor(s, userLocation);
  const rating = ratingFor(s);
  const ratingCount = toNumber(s.rating_count);
  const openNow = isSpotOpenNow(s);
  const alwaysOpen = isSpotAlwaysOpen(s);
  const amenities = amenitiesFor(s);
  const description = descriptionFor(s, address);
  const isPrivate = s.access_type === "private";

  const bodyIn = progress.interpolate({
    inputRange: [0, 0.55, 1],
    outputRange: [0, 0, 1],
    extrapolate: "clamp",
  });

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={() => close()}>
      <View style={styles.peekRoot}>
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: progress }]}>
          <BlurView
            intensity={30}
            tint="light"
            experimentalBlurMethod={Platform.OS === "android" ? "dimezisBlurView" : undefined}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.peekTint} />
        </Animated.View>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => close()} accessibilityLabel="Close" />

        <Animated.View
          style={[
            styles.peekCard,
            {
              width: cardWidth,
              marginTop: insets.top,
              opacity: progress.interpolate({
                inputRange: [0, 0.08, 1],
                outputRange: [0, 1, 1],
                extrapolate: "clamp",
              }),
              transform: [
                { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [startX, 0] }) },
                { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [startY, 0] }) },
                { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [startScale, 1] }) },
              ],
            },
          ]}
        >
          <Pressable style={styles.peekHero} onPress={() => close(() => onOpen(s))}>
            <SpotPhoto spot={s} initialSize={44} failed={heroFailed} onFail={() => setHeroFailed(true)} />
            <LinearGradient
              colors={["rgba(0,0,0,0.22)", "rgba(0,0,0,0)", "rgba(0,0,0,0)", "rgba(0,0,0,0.35)"]}
              locations={[0, 0.3, 0.7, 1]}
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            />
            {rating ? (
              <View style={styles.heroRating}>
                <Star size={12} color={Colors.accent} fill={Colors.accent} strokeWidth={2} />
                <Text style={styles.heroRatingText}>{rating}</Text>
                {ratingCount && ratingCount > 0 ? (
                  <Text style={styles.heroRatingCount}>
                    · {Math.round(ratingCount)} review{Math.round(ratingCount) === 1 ? "" : "s"}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </Pressable>

          <Pressable
            style={styles.closeButton}
            onPress={() => close()}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <X size={16} color={Colors.dark} strokeWidth={2.6} />
          </Pressable>

          <Animated.View
            style={[
              styles.peekBody,
              {
                opacity: bodyIn,
                transform: [{ translateY: bodyIn.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }],
              },
            ]}
          >
            <View style={styles.titleBlock}>
              <Text style={styles.peekTitle} numberOfLines={2}>
                {title}
              </Text>
              {address ? (
                <Text style={styles.peekAddress} numberOfLines={1}>
                  {address}
                </Text>
              ) : null}
            </View>

            <View style={styles.metaRow}>
              {distance ? (
                <MetaChip
                  icon={<Navigation size={12} color={Colors.primary} strokeWidth={2.6} />}
                  label={distance}
                />
              ) : null}
              {openNow !== null ? (
                <MetaChip
                  icon={<Clock size={12} color={openNow ? "#1E7A4F" : "#8A8A8A"} strokeWidth={2.6} />}
                  label={alwaysOpen ? "Open 24h" : openNow ? "Open now" : "Closed now"}
                  tone={openNow ? "green" : "grey"}
                />
              ) : null}
              {isPrivate ? (
                <MetaChip icon={<Lock size={12} color={Colors.dark} strokeWidth={2.6} />} label="Private" tone="grey" />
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
                  <View key={label} style={styles.amenity}>
                    <Icon size={14} color={Colors.primary} strokeWidth={2.2} />
                    <Text style={styles.amenityText}>{label}</Text>
                  </View>
                ))}
              </View>
            ) : null}

            {/* Open leads at half the width; send and review share the rest. */}
            <View style={styles.actionRow}>
              <Button
                label="Open spot"
                variant="default"
                icon={<ArrowRight size={16} color="#ffffff" strokeWidth={2.6} />}
                iconPosition="right"
                style={styles.actionPrimary}
                onPress={() => close(() => onOpen(s))}
              />
              <Button
                variant="secondary"
                icon={<Send size={18} color={Colors.primary} strokeWidth={2.4} />}
                style={styles.actionSecondary}
                onPress={() => close(() => onShare(s))}
              />
              <Button
                variant="secondary"
                icon={<MessageSquarePlus size={18} color={Colors.primary} strokeWidth={2.4} />}
                style={styles.actionSecondary}
                onPress={() => close(() => onReview(s))}
              />
            </View>
          </Animated.View>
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
  onShareSpot,
  onReviewSpot,
  emptyLabel,
}: SpotBoardProps) {
  const { width } = useWindowDimensions();
  const [selected, setSelected] = useState<{ spot: StudySpot; origin: Rect | null } | null>(null);
  const columnWidth = Math.floor((width - SIDE * 2 - GAP) / 2);

  const fullWidth = width - SIDE * 2;

  // The board is a run of sections: a full-width feature card (the first spot
  // with a photo in each group of FEATURE_EVERY), then a two-column masonry of
  // the rest, where each spot drops into whichever column is shorter.
  const sections = useMemo(() => {
    type Item = { spot: StudySpot; index: number };
    const out: { feature: Item | null; columns: Item[][] }[] = [];
    for (let start = 0; start < spots.length; start += FEATURE_EVERY) {
      const group = spots.slice(start, start + FEATURE_EVERY).map((spot, i) => ({ spot, index: start + i }));
      const featureAt = group.length >= 3 ? group.findIndex((g) => spotCoverUrl(g.spot)) : -1;
      const feature = featureAt >= 0 ? group[featureAt] : null;
      const rest = featureAt >= 0 ? group.filter((_, i) => i !== featureAt) : group;
      const cols: Item[][] = [[], []];
      const heights = [0, 0];
      for (const item of rest) {
        const target = heights[0] <= heights[1] ? 0 : 1;
        cols[target].push(item);
        heights[target] += tileHeightFor(item.spot, columnWidth) + GAP;
      }
      out.push({ feature, columns: cols });
    }
    return out;
  }, [columnWidth, spots]);

  const handleTilePress = useCallback((spot: StudySpot, origin: Rect | null) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setSelected({ spot, origin });
  }, []);

  const handleClosed = useCallback(() => setSelected(null), []);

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
          sections.map((section, si) => (
            <View key={si} style={styles.section}>
              {section.feature ? (
                <BoardTile
                  spot={section.feature.spot}
                  index={section.feature.index}
                  width={fullWidth}
                  feature
                  hidden={selected?.spot.id === section.feature.spot.id}
                  distanceLabel={distanceLabelFor(section.feature.spot, userLocation)}
                  onPress={handleTilePress}
                />
              ) : null}
              <View style={styles.columns}>
                {section.columns.map((col, ci) => (
                  <View
                    key={ci}
                    style={[styles.column, { width: columnWidth }, ci === 1 && (si + 1) % 2 === 1 && styles.columnOffset]}
                  >
                    {col.map(({ spot, index }) => (
                      <BoardTile
                        key={spot.id}
                        spot={spot}
                        index={index}
                        width={columnWidth}
                        hidden={selected?.spot.id === spot.id}
                        distanceLabel={distanceLabelFor(spot, userLocation)}
                        onPress={handleTilePress}
                      />
                    ))}
                  </View>
                ))}
              </View>
            </View>
          ))
        )}
      </ScrollView>

      <SpotPeek
        spot={selected?.spot ?? null}
        origin={selected?.origin ?? null}
        userLocation={userLocation}
        onClosed={handleClosed}
        onOpen={onOpenSpot}
        onShare={onShareSpot}
        onReview={onReviewSpot}
      />
    </>
  );
}

const styles = StyleSheet.create({
  boardContent: {
    paddingHorizontal: SIDE,
    paddingTop: 10,
  },
  section: {
    gap: GAP + 2,
    marginBottom: GAP + 2,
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
    shadowOpacity: 0.12,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  // No-photo tiles sit lighter on the page.
  tileShadowSoft: {
    shadowOpacity: 0.06,
    backgroundColor: "#EAF2FB",
  },
  tileFrame: {
    flex: 1,
  },
  tile: {
    flex: 1,
    borderRadius: 22,
    overflow: "hidden",
  },
  tileFeature: {
    borderRadius: 26,
  },
  tileFooterFeature: {
    left: 16,
    right: 16,
    bottom: 16,
  },
  tileTitleFeature: {
    fontFamily: Fonts.gabarito.bold,
    fontSize: 21,
    lineHeight: 25,
  },
  noShadow: {
    textShadowRadius: 0,
  },
  fallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  fallbackInitial: {
    fontFamily: Fonts.gabarito.black,
    color: "rgba(255,255,255,0.3)",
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
    backgroundColor: "rgba(255,255,255,0.9)",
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
    backgroundColor: "rgba(25,25,25,0.22)",
  },
  peekCard: {
    backgroundColor: "#ffffff",
    borderRadius: 28,
    overflow: "hidden",
    shadowColor: "#1A61A8",
    shadowOpacity: 0.18,
    shadowRadius: 28,
    shadowOffset: { width: 0, height: 16 },
    elevation: 14,
  },
  peekHero: {
    height: HERO_HEIGHT,
    backgroundColor: "#EDEDED",
  },
  heroRating: {
    position: "absolute",
    left: 14,
    bottom: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.92)",
  },
  heroRatingText: {
    fontFamily: Fonts.gabarito.semiBold,
    fontSize: 13,
    color: Colors.dark,
  },
  heroRatingCount: {
    fontFamily: Fonts.instrument.medium,
    fontSize: 12,
    color: "#6F6F6F",
  },
  closeButton: {
    position: "absolute",
    top: 12,
    left: 12,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.92)",
  },
  peekBody: {
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 18,
    gap: 14,
  },
  titleBlock: {
    gap: 3,
  },
  peekTitle: {
    fontFamily: Fonts.gabarito.bold,
    fontSize: 22,
    lineHeight: 26,
    color: Colors.dark,
  },
  peekAddress: {
    fontFamily: Fonts.instrument.regular,
    fontSize: 13.5,
    color: "#7A7A7A",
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
  },
  chip_blue: {
    backgroundColor: "#EEF4FB",
  },
  chip_green: {
    backgroundColor: "#E7F5EE",
  },
  chip_grey: {
    backgroundColor: "#F2F2F2",
  },
  metaChipText: {
    fontFamily: Fonts.gabarito.medium,
    fontSize: 12.5,
    color: Colors.dark,
  },
  peekDescription: {
    fontFamily: Fonts.instrument.regular,
    fontSize: 14,
    lineHeight: 20,
    color: "#3D3D3D",
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  actionPrimary: {
    flex: 2,
  },
  actionSecondary: {
    flex: 1,
  },
  amenityRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: 14,
    rowGap: 8,
    paddingVertical: 2,
  },
  amenity: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  amenityText: {
    fontFamily: Fonts.instrument.medium,
    fontSize: 13,
    color: Colors.dark,
  },
});
