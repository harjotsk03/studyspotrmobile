/**
 * Create-a-spot, version B (Stage 2 A/B test redesign).
 *
 * Three short steps and a review, then a "your spot is live" screen:
 *   1. Where   – locate / search / drop a pin, address fills itself, optional
 *                floor or room, and public vs private access.
 *   2. Vibe    – noise, light, seating and amenities on one screen.
 *   3. Hours & photo – not sure / 24h / set times; take a photo or pick one
 *                from the camera roll (a photo is required).
 *   Review     – every section with its own Edit link, then publish.
 *
 * The same screens also edit an existing spot (route "EditSpot"): the form
 * is prefilled, photo/rating are skipped, and the last step saves changes.
 */
import {
  ActivityIndicator,
  Alert,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { type ComponentRef, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import MapView, { Marker } from "react-native-maps";
import { captureRef } from "react-native-view-shot";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  ArrowLeft,
  Camera,
  Check,
  Coffee,
  Globe,
  ImagePlus,
  Lock,
  Map as MapIcon,
  MapPin,
  Navigation,
  Pencil,
  Plug,
  Presentation,
  Search,
  Sparkles,
  Star,
  Users,
  Wifi,
  X,
} from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Button from "../components/Button";
import AppConfirmModal from "../components/AppConfirmModal";
import FadeInUp from "../components/FadeInUp";
import Input from "../components/Input";
import SmoothProgressBar from "../components/SmoothProgressBar";
import { Colors } from "../constants/Colors";
import { Fonts } from "../constants/Fonts";
import { useAuth } from "../context/AuthContext";
import { type StudySpot, useSpots } from "../context/SpotsContext";
import type { RootStackParamList, SpotsStackParamList } from "../types/navigation";
import {
  createSpotMultipart,
  fetchSpotById,
  SpotDuplicateError,
  updateSpotMultipart,
} from "../utils/spotsApi";
import { getSpotCoordinates } from "../utils/getSpotCoordinates";
import { getSpotTitle } from "../utils/getSpotTitle";
import { isSpotAlwaysOpen } from "../utils/spotHours";
import { useToast } from "../context/ToastContext";
import { formatDistance, type PlaceSuggestion, searchPlaces } from "../utils/placeSearch";
import {
  AmenityCard,
  asStudySpot,
  boolSpot,
  formatGeocodedAddress,
  formatTimeLabel,
  LIGHTING_CHOICES,
  NOISE_CHOICES,
  pickChipOption,
  TABLES_CHOICES,
  TimeSelectRow,
  VibePicker,
} from "./SpotWizardScreen";

type Props = NativeStackScreenProps<
  SpotsStackParamList & Pick<RootStackParamList, "CreateSpot" | "SpotViewer">,
  "CreateSpot" | "EditSpot"
>;

type Coords = { latitude: number; longitude: number };
type HoursMode = "unsure" | "always" | "set";
type AccessType = "public" | "private";
type Photo =
  | { kind: "own"; asset: ImagePicker.ImagePickerAsset }
  /** Snapshot of the map around the pin, for people who aren't at the spot. */
  | { kind: "map"; uri: string };

const STEP_COPY = [
  { title: "Where is it?", subtitle: "Find it on the map. We'll fill in the address for you." },
  { title: "What's it like?", subtitle: "Quick picks. Leave anything you're not sure about." },
  { title: "Hours and a photo", subtitle: "Every spot needs a photo. Snap one or pick one you already have." },
  { title: "Look good?", subtitle: "Tap Edit on anything you want to change." },
] as const;
const FORM_STEPS = 3;
const MAP_HEIGHT = 230;
const MAP_DELTA = { latitudeDelta: 0.006, longitudeDelta: 0.006 };
/** SFU Burnaby, used only until we know where the user is. */
const FALLBACK: Coords = { latitude: 49.2781, longitude: -122.9199 };

function looksLikeStreetAddress(text: string) {
  return /^\d/.test(text.trim());
}

/** A place name from reverse geocoding ("Bennett Library"), not a street line. */
function placeNameFrom(result: Location.LocationGeocodedAddress | undefined): string {
  const name = typeof result?.name === "string" ? result.name.trim() : "";
  if (!name || looksLikeStreetAddress(name)) return "";
  const street = [result?.streetNumber, result?.street].filter(Boolean).join(" ").trim();
  return name === street ? "" : name;
}

const choiceValues = (c: { value: string }[]) => c.map((x) => x.value);

export default function SpotCreateFlowScreen({ route, navigation }: Props) {
  const isEdit = route.name === "EditSpot";
  const editSpot: StudySpot | undefined =
    route.name === "EditSpot" && route.params && "spot" in route.params ? route.params.spot : undefined;
  const editCoords = useMemo(() => (editSpot ? getSpotCoordinates(editSpot) : null), [editSpot]);
  const { showToast } = useToast();
  const insets = useSafeAreaInsets();
  const { profile, token } = useAuth();
  const { refetchSpots } = useSpots();
  const user = profile?.userProfile;
  const mapRef = useRef<MapView | null>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);

  const startPin = useMemo<Coords | null>(() => {
    if (isEdit) return editCoords;
    const p = route.params as { latitude?: number; longitude?: number } | undefined;
    if (p && Number.isFinite(p.latitude) && Number.isFinite(p.longitude)) {
      return { latitude: Number(p.latitude), longitude: Number(p.longitude) };
    }
    return null;
  }, [route.params, isEdit, editCoords]);

  const [step, setStep] = useState(0);
  const [fromReview, setFromReview] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [publishing, setPublishing] = useState(false);
  const [created, setCreated] = useState<StudySpot | null>(null);
  const [duplicateSpot, setDuplicateSpot] = useState<StudySpot | null>(null);

  // Step 1 · where
  const [pin, setPin] = useState<Coords | null>(startPin);
  const [address, setAddress] = useState(() => (typeof editSpot?.address === "string" ? editSpot.address : ""));
  const [locating, setLocating] = useState(false);
  const [query, setQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [placeResults, setPlaceResults] = useState<PlaceSuggestion[]>([]);
  const [placeSearching, setPlaceSearching] = useState(false);
  const [placeSearchFailed, setPlaceSearchFailed] = useState(false);
  const [nameSuggestion, setNameSuggestion] = useState("");
  const [name, setName] = useState(() => (editSpot ? getSpotTitle(editSpot) : ""));
  const [floor, setFloor] = useState("");
  const [access, setAccess] = useState<AccessType>(() => (editSpot?.access_type === "private" ? "private" : "public"));
  const [accessNote, setAccessNote] = useState(() => (typeof editSpot?.access_note === "string" ? editSpot.access_note : ""));

  // Step 2 · vibe
  const [noise, setNoise] = useState(() => pickChipOption(editSpot?.noice_level ?? editSpot?.noise_level, choiceValues(NOISE_CHOICES), "Moderate"));
  const [lighting, setLighting] = useState(() => pickChipOption(editSpot?.lighting, choiceValues(LIGHTING_CHOICES), "Moderate"));
  const [tables, setTables] = useState(() => pickChipOption(editSpot?.tables, choiceValues(TABLES_CHOICES), "Enough"));
  const [wifi, setWifi] = useState(() => boolSpot(editSpot?.wifi_available, true));
  const [outlets, setOutlets] = useState(() => boolSpot(editSpot?.outlets_available, true));
  const [foodDrink, setFoodDrink] = useState(() => boolSpot(editSpot?.food_drink_allowed, false));
  const [whiteboards, setWhiteboards] = useState(() => boolSpot(editSpot?.whiteboards_available, false));
  const [groupWork, setGroupWork] = useState(() => boolSpot(editSpot?.group_work_friendly, false));
  const [description, setDescription] = useState(() => (typeof editSpot?.description === "string" ? editSpot.description : ""));

  // Step 3 · hours & photo
  const [hoursMode, setHoursMode] = useState<HoursMode>(() =>
    isSpotAlwaysOpen(editSpot)
      ? "always"
      : typeof editSpot?.open_time === "string" && editSpot.open_time.trim() && typeof editSpot?.close_time === "string" && editSpot.close_time.trim()
        ? "set"
        : "unsure",
  );
  const [openTime, setOpenTime] = useState(() => (typeof editSpot?.open_time === "string" && editSpot.open_time.trim() ? editSpot.open_time.trim() : "08:00"));
  const [closeTime, setCloseTime] = useState(() => (typeof editSpot?.close_time === "string" && editSpot.close_time.trim() ? editSpot.close_time.trim() : "22:00"));
  const [hoursPicker, setHoursPicker] = useState<"open" | "close" | null>(null);
  const [photo, setPhoto] = useState<Photo | null>(null);
  // Snapshot of the step-1 map (as the user saw it, pin included), captured when leaving step 1.
  const mapCaptureRef = useRef<ComponentRef<typeof View> | null>(null);
  const [mapSnapshotUri, setMapSnapshotUri] = useState<string | null>(null);
  const [rating, setRating] = useState(0);
  const [review, setReview] = useState("");


  const creatorName = useMemo(() => {
    if (!user) return "";
    const full = [user.first_name, user.last_name].filter(Boolean).join(" ").trim();
    return full || user.username || "Member";
  }, [user]);

  const fullName = useMemo(() => {
    const base = name.trim();
    const extra = floor.trim();
    return extra ? `${base} · ${extra}` : base;
  }, [name, floor]);

  const clearError = (key: string) =>
    setErrors((cur) => {
      if (!cur[key]) return cur;
      const next = { ...cur };
      delete next[key];
      return next;
    });

  // The native map isn't always ready when we want to move it (right after
  // the screen opens, or while it's unmounting between steps). Calling
  // animateToRegion then makes RN log "dispatchCommand was called with a ref
  // that isn't a native component". So we hold the move until onMapReady.
  const mapReadyRef = useRef(false);
  const pendingMoveRef = useRef<Coords | null>(null);

  const moveMap = useCallback((c: Coords) => {
    if (Platform.OS === "web") return;
    if (!mapReadyRef.current || !mapRef.current) {
      pendingMoveRef.current = c;
      return;
    }
    mapRef.current.animateToRegion({ ...c, ...MAP_DELTA }, 380);
  }, []);

  const handleMapReady = useCallback(() => {
    mapReadyRef.current = true;
    const queued = pendingMoveRef.current;
    pendingMoveRef.current = null;
    if (queued) mapRef.current?.animateToRegion({ ...queued, ...MAP_DELTA }, 380);
  }, []);

  // Step 0 is the only step with this map, so it remounts when you come back.
  useEffect(() => {
    if (step !== 0) mapReadyRef.current = false;
  }, [step]);

  /** Drops the pin, fills the address, and suggests a name when it can. */
  const placePin = useCallback(
    async (c: Coords, opts?: { suggestName?: string; address?: string }) => {
      setPin(c);
      clearError("location");
      moveMap(c);
      if (opts?.address) {
        // Picked from search: we already know the place and its address.
        setAddress(opts.address);
        clearError("address");
        setNameSuggestion(opts.suggestName?.trim() ?? "");
        return;
      }
      try {
        const rev = await Location.reverseGeocodeAsync(c);
        const first = rev?.[0];
        const composed = first ? formatGeocodedAddress(first, "") : "";
        if (composed) {
          setAddress(composed);
          clearError("address");
        }
        const suggestion = opts?.suggestName?.trim() || placeNameFrom(first);
        setNameSuggestion(suggestion);
      } catch {
        // Address stays editable if reverse geocoding fails.
      }
    },
    [moveMap],
  );

  const useMyLocation = useCallback(
    async (silent = false) => {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== "granted") {
        if (!silent) Alert.alert("Location is off", "Allow location, or search for the place instead.");
        return;
      }
      setLocating(true);
      try {
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        await placePin({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
      } catch {
        if (!silent) Alert.alert("Couldn't find you", "Try again, or tap the map to drop a pin.");
      } finally {
        setLocating(false);
      }
    },
    [placePin],
  );

  // Start from the long-pressed point, or from where the user is right now.
  useEffect(() => {
    if (isEdit) return;
    const t = setTimeout(() => {
      if (startPin) void placePin(startPin);
      else void useMyLocation(true);
    }, 300);
    return () => clearTimeout(t);
    // Run once on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    navigation.setOptions({ gestureEnabled: !publishing && !created });
  }, [publishing, created, navigation]);

  // Search-as-you-type. Waits for a short pause in typing, and drops answers
  // to older queries so results never jump back to something stale.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setPlaceResults([]);
      setPlaceSearching(false);
      setPlaceSearchFailed(false);
      return;
    }
    const controller = new AbortController();
    setPlaceSearching(true);
    const t = setTimeout(() => {
      searchPlaces(q, pin ?? FALLBACK, controller.signal)
        .then((results) => {
          setPlaceResults(results);
          setPlaceSearchFailed(false);
        })
        .catch((e: unknown) => {
          if ((e as { name?: string })?.name === "AbortError") return;
          setPlaceResults([]);
          setPlaceSearchFailed(true);
        })
        .finally(() => {
          if (!controller.signal.aborted) setPlaceSearching(false);
        });
    }, 300);
    return () => {
      clearTimeout(t);
      controller.abort();
    };
    // Bias by where the pin was when they started typing; don't re-search when it moves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const pickPlace = (s: PlaceSuggestion) => {
    Keyboard.dismiss();
    setSearchFocused(false);
    setQuery("");
    setPlaceResults([]);
    void placePin(
      { latitude: s.latitude, longitude: s.longitude },
      { suggestName: s.isPlace ? s.title : "", address: s.address },
    );
  };

  /** Search button on the keyboard: take the top suggestion, or fall back to the phone's geocoder. */
  const searchPlace = async () => {
    const q = query.trim();
    if (!q) return;
    if (placeResults.length > 0) {
      pickPlace(placeResults[0]);
      return;
    }
    setLocating(true);
    try {
      const fresh = await searchPlaces(q, pin ?? FALLBACK).catch(() => []);
      if (fresh.length > 0) {
        pickPlace(fresh[0]);
        return;
      }
      // Phone geocoder as a last resort, but only accept a match near the pin.
      const origin = pin ?? FALLBACK;
      const results = (await Location.geocodeAsync(q)).filter(
        (r) => Math.abs(r.latitude - origin.latitude) < 0.55 && Math.abs(r.longitude - origin.longitude) < 0.85,
      );
      if (!results.length) throw new Error("none");
      Keyboard.dismiss();
      setQuery("");
      await placePin(
        { latitude: results[0].latitude, longitude: results[0].longitude },
        { suggestName: looksLikeStreetAddress(q) ? "" : q },
      );
    } catch {
      Alert.alert("Couldn't find that", "Try a different name, or tap the map to drop a pin.");
    } finally {
      setLocating(false);
    }
  };

  // ── Photo options ──────────────────────────────────────────────────────
  const takePhoto = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (perm.status !== "granted") {
      Alert.alert("Camera is off", "Allow camera access, or choose a photo instead.");
      return;
    }
    const result = await ImagePicker.launchCameraAsync({ quality: 0.85 });
    if (!result.canceled && result.assets?.[0]) {
      setPhoto({ kind: "own", asset: result.assets[0] });
      clearError("photo");
    }
  };

  const choosePhoto = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (perm.status !== "granted") {
      Alert.alert("Photos are off", "Allow photo access, or use a map cover for now.");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.85,
    });
    if (!result.canceled && result.assets?.[0]) {
      setPhoto({ kind: "own", asset: result.assets[0] });
      clearError("photo");
    }
  };

  const useMapCover = () => {
    if (!mapSnapshotUri) {
      Alert.alert("Couldn't make the map cover", "Go back, re-drop your pin, and try again, or add a photo of your own.");
      return;
    }
    setPhoto({ kind: "map", uri: mapSnapshotUri });
    clearError("photo");
  };

  const photoUri = photo ? (photo.kind === "own" ? photo.asset.uri : photo.uri) : null;

  // ── Navigation between steps ───────────────────────────────────────────
  const validate = (s: number): boolean => {
    const next: Record<string, string> = {};
    if (s === 0) {
      if (!pin) next.location = "Drop a pin first";
      if (!address.trim()) next.address = "Add the address";
      if (!name.trim()) next.name = "Give it a name";
      if (access === "private" && !accessNote.trim()) next.accessNote = "Say who can get in";
    }
    if (s === 2 && !isEdit) {
      if (!photo) next.photo = "Add a photo";
      if (rating < 1) next.rating = "Tap a star";
    }
    setErrors(next);
    if (Object.keys(next).length) {
      requestAnimationFrame(() => scrollRef.current?.scrollTo({ y: 0, animated: true }));
      return false;
    }
    return true;
  };

  const goNext = async () => {
    if (step === FORM_STEPS) {
      void publish(false);
      return;
    }
    if (!validate(step)) return;
    if (!isEdit && step === 0 && pin && Platform.OS !== "web" && mapCaptureRef.current) {
      try {
        // Screenshot of the step-1 map exactly as shown (same style, pin, zoom).
        const uri = await captureRef(mapCaptureRef, { format: "jpg", quality: 0.92, result: "tmpfile" });
        setMapSnapshotUri(uri);
      } catch {
        setMapSnapshotUri(null);
      }
    }
    if (fromReview) {
      setFromReview(false);
      setStep(FORM_STEPS);
    } else {
      setStep((x) => x + 1);
    }
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  };

  const goBack = () => {
    if (publishing) return;
    setErrors({});
    if (fromReview) {
      setFromReview(false);
      setStep(FORM_STEPS);
      return;
    }
    if (step > 0) setStep((x) => x - 1);
    else navigation.goBack();
  };

  const editSection = (s: number) => {
    setFromReview(true);
    setStep(s);
  };

  const openSpot = (spot: StudySpot) => {
    const names = navigation.getState()?.routeNames ?? [];
    if (names.includes("SpotDetail")) navigation.replace("SpotDetail", { spot });
    else navigation.replace("SpotViewer", { spot });
  };

  const editExisting = (spot: StudySpot) => {
    const names = navigation.getState()?.routeNames ?? [];
    if (names.includes("EditSpot")) navigation.replace("EditSpot", { spot });
    else navigation.replace("SpotViewer", { spot });
  };

  // ── Publish ────────────────────────────────────────────────────────────
  const publish = async (allowDuplicate = false) => {
    if (!user?.id) {
      Alert.alert("Sign in", "You need an account to add a spot.");
      return;
    }
    if (isEdit) {
      if (!validate(0) || !pin || !editSpot?.id) return;
      setPublishing(true);
      try {
        await updateSpotMultipart(
          {
            spot_id: editSpot.id,
            user_id: user.id,
            created_by_id: user.id,
            name: fullName,
            description: description.trim(),
            address: address.trim(),
            latitude: pin.latitude,
            longitude: pin.longitude,
            access_type: access,
            access_note: access === "private" ? accessNote.trim() : null,
            noice_level: noise,
            lighting,
            tables,
            food_drink_allowed: foodDrink,
            wifi_available: wifi,
            outlets_available: outlets,
            whiteboards_available: whiteboards,
            group_work_friendly: groupWork,
            is_24_hours: hoursMode === "always",
            open_time: hoursMode === "set" ? openTime : hoursMode === "always" ? "00:00" : null,
            close_time: hoursMode === "set" ? closeTime : hoursMode === "always" ? "00:00" : null,
          },
          [],
          token,
        );
        await refetchSpots().catch(() => {});
        showToast("Spot updated");
        navigation.goBack();
      } catch (e) {
        Alert.alert("Couldn't save your changes", e instanceof Error ? e.message : "Try again in a moment.");
      } finally {
        setPublishing(false);
      }
      return;
    }
    if (!validate(0) || !validate(2) || !pin || !photo) return;

    const payload: Record<string, unknown> = {
      created_by_id: user.id,
      created_by_name: creatorName,
      created_via: "B",
      name: fullName,
      description: description.trim(),
      address: address.trim(),
      latitude: pin.latitude,
      longitude: pin.longitude,
      access_type: access,
      access_note: access === "private" ? accessNote.trim() : null,
      noice_level: noise,
      lighting,
      tables,
      food_drink_allowed: foodDrink,
      wifi_available: wifi,
      outlets_available: outlets,
      whiteboards_available: whiteboards,
      group_work_friendly: groupWork,
      is_24_hours: hoursMode === "always",
      open_time: hoursMode === "set" ? openTime : hoursMode === "always" ? "00:00" : null,
      close_time: hoursMode === "set" ? closeTime : hoursMode === "always" ? "00:00" : null,
      rating,
      content: review.trim(),
      ...(allowDuplicate ? { allow_duplicate: true } : {}),
    };
    const files: { uri: string; mimeType?: string | null; fileName?: string | null }[] = [];
    if (photo.kind === "own") {
      files.push({ uri: photo.asset.uri, mimeType: photo.asset.mimeType, fileName: photo.asset.fileName });
    } else {
      files.push({ uri: photo.uri, mimeType: "image/jpeg", fileName: "map-cover.jpg" });
      payload.photo_kind = "map";
    }

    setPublishing(true);
    try {
      const result = await createSpotMultipart(payload, files, token);
      await refetchSpots().catch(() => {});
      let spot = asStudySpot(result);
      if (!spot && typeof (result as { id?: unknown }).id === "string") {
        spot = await fetchSpotById((result as { id: string }).id).catch(() => null);
      }
      setCreated(
        spot ?? ({ id: "", name: fullName, address: address.trim(), image_url: photoUri ?? undefined } as StudySpot),
      );
    } catch (e) {
      if (e instanceof SpotDuplicateError) {
        const existing = e.duplicate.spot;
        const existingName = (typeof existing?.name === "string" && existing.name.trim()) || "This spot";
        setDuplicateSpot({ ...(existing as StudySpot), name: existingName });
        return;
      }
      Alert.alert("Couldn't add your spot", e instanceof Error ? e.message : "Try again in a moment.");
    } finally {
      setPublishing(false);
    }
  };

  // ── Success screen ─────────────────────────────────────────────────────
  if (created) {
    const image =
      typeof created.image_url === "string" && created.image_url ? created.image_url : photoUri;
    return (
      <View style={[styles.screen, styles.liveScreen, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 16 }]}>
        <FadeInUp style={styles.liveBody}>
          <View style={styles.liveCardWrap}>
            <View style={styles.liveTape} />
            <View style={styles.liveCard}>
              {image ? <Image source={{ uri: image }} style={styles.liveImage} /> : <View style={[styles.liveImage, styles.liveImageEmpty]} />}
              <View style={styles.liveCardText}>
                <Text style={styles.liveSpotName} numberOfLines={2}>{getName(created, fullName)}</Text>
                <View style={styles.liveAddressRow}>
                  <MapPin size={14} color="#777" />
                  <Text style={styles.liveAddress} numberOfLines={1}>{address}</Text>
                </View>
                {access === "private" ? (
                  <View style={styles.privateTag}>
                    <Lock size={12} color={Colors.primary} strokeWidth={2.4} />
                    <Text style={styles.privateTagText} numberOfLines={1}>Private · {accessNote.trim()}</Text>
                  </View>
                ) : null}
              </View>
            </View>
          </View>
          <View style={styles.liveBadge}>
            <Check size={16} color="#fff" strokeWidth={3} />
          </View>
          <Text style={styles.liveTitle}>Your spot is live</Text>
          <Text style={styles.liveSubtitle}>
            Thanks for adding it. Other students can find it on the map right now.
          </Text>
        </FadeInUp>
        <View style={styles.liveActions}>
          <Button
            label="View spot"
            variant="default"
            fullWidth
            onPress={() => (created.id ? openSpot(created) : navigation.goBack())}
          />
          <View style={styles.liveRow}>
            <View style={{ flex: 1 }}>
              <Button
                label="Share"
                variant="outline"
                fullWidth
                onPress={() =>
                  void Share.share({
                    message: `I just added ${getName(created, fullName)} to Study Spotr. Come study with me there.`,
                  })
                }
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button label="Done" variant="secondary" fullWidth onPress={() => navigation.goBack()} />
            </View>
          </View>
        </View>
      </View>
    );
  }

  // ── Steps ──────────────────────────────────────────────────────────────
  let body: ReactNode = null;

  if (step === 0) {
    body = (
      <>
        <Input
          value={query}
          onChangeText={setQuery}
          placeholder="Search a place or address"
          returnKeyType="search"
          onSubmitEditing={() => void searchPlace()}
          onFocus={() => setSearchFocused(true)}
          onBlur={() => setSearchFocused(false)}
          autoCorrect={false}
          clearButtonMode="while-editing"
          icon={<Search size={18} color="#999" />}
          rightIcon={
            locating ? (
              <ActivityIndicator size="small" color={Colors.primary} />
            ) : (
              <Pressable onPress={() => void useMyLocation()} hitSlop={10} accessibilityLabel="Use my location">
                <Navigation size={18} color={Colors.primary} />
              </Pressable>
            )
          }
        />

        {query.trim().length >= 2 && (searchFocused || placeResults.length > 0) ? (
          <View style={styles.placeList}>
            {placeResults.map((s, i) => (
              <Pressable
                key={s.id}
                onPress={() => pickPlace(s)}
                style={({ pressed }) => [
                  styles.placeRow,
                  i < placeResults.length - 1 ? styles.placeRowDivider : null,
                  pressed ? styles.placeRowPressed : null,
                ]}
              >
                <View style={styles.placeIcon}>
                  <MapPin size={16} color={Colors.primary} />
                </View>
                <View style={styles.placeText}>
                  <Text style={styles.placeTitle} numberOfLines={1}>{s.title}</Text>
                  <Text style={styles.placeSubtitle} numberOfLines={1}>
                    {[s.distanceKm != null ? formatDistance(s.distanceKm) : "", s.subtitle].filter(Boolean).join(" · ")}
                  </Text>
                </View>
              </Pressable>
            ))}
            {placeResults.length === 0 ? (
              <View style={styles.placeRow}>
                {placeSearching ? <ActivityIndicator size="small" color={Colors.primary} /> : null}
                <Text style={styles.placeEmpty}>
                  {placeSearching
                    ? "Looking…"
                    : placeSearchFailed
                      ? "Search isn't working right now. Tap the map to drop a pin."
                      : "Nothing nearby by that name. Try another name, or tap the map to drop a pin."}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        <View style={[styles.mapWrap, errors.location ? styles.errorBorder : null]}>
          {Platform.OS === "web" ? (
            <View style={styles.mapWeb}>
              <Text style={styles.muted}>Map pinning works in the phone app.</Text>
            </View>
          ) : (
            <View ref={mapCaptureRef} collapsable={false} style={StyleSheet.absoluteFill}>
            <MapView
              ref={mapRef}
              onMapReady={handleMapReady}
              style={StyleSheet.absoluteFill}
              initialRegion={{ ...(startPin ?? FALLBACK), ...MAP_DELTA }}
              showsUserLocation
              showsMyLocationButton={false}
              showsPointsOfInterests={false}
                userInterfaceStyle="light"
              toolbarEnabled={false}
              rotateEnabled={false}
              pitchEnabled={false}
              onPress={(e) => void placePin(e.nativeEvent.coordinate)}
              onLongPress={(e) => void placePin(e.nativeEvent.coordinate)}
            >
              {pin ? (
                <Marker
                  coordinate={pin}
                  draggable
                  anchor={{ x: 0.5, y: 1 }}
                  onDragEnd={(e) => void placePin(e.nativeEvent.coordinate)}
                >
                  <View style={styles.pin}>
                    <MapPin color="#fff" size={20} strokeWidth={2.4} />
                  </View>
                </Marker>
              ) : null}
            </MapView>
            </View>
          )}
          <View style={styles.mapHint} pointerEvents="none">
            <Text style={styles.mapHintText}>
              {pin ? "Tap or drag to move the pin" : "Tap the map to drop a pin"}
            </Text>
          </View>
        </View>
        {errors.location ? <Text style={styles.errorText}>{errors.location}</Text> : null}

        <Input
          label="Address"
          value={address}
          onChangeText={(v) => {
            setAddress(v);
            if (v.trim()) clearError("address");
          }}
          error={errors.address}
          placeholder="Fills in when you drop a pin"
          containerStyle={styles.gap}
        />

        <Input
          label="Spot name"
          value={name}
          onChangeText={(v) => {
            setName(v);
            if (v.trim()) clearError("name");
          }}
          error={errors.name}
          placeholder="e.g. Bennett Library"
          containerStyle={styles.gap}
        />
        {nameSuggestion && nameSuggestion !== name.trim() ? (
          <Pressable
            style={styles.suggestion}
            onPress={() => {
              setName(nameSuggestion);
              clearError("name");
            }}
          >
            <Sparkles size={14} color={Colors.primary} />
            <Text style={styles.suggestionText} numberOfLines={1}>
              Use "{nameSuggestion}"
            </Text>
          </Pressable>
        ) : null}

        <Input
          label="Floor or room (optional)"
          value={floor}
          onChangeText={setFloor}
          placeholder="e.g. 4th floor, by the windows"
          containerStyle={styles.gap}
        />

        <Text style={[styles.label, styles.gapLg]}>Who can study here?</Text>
        <View style={styles.accessRow}>
          <AccessOption
            title="Public"
            subtitle="Anyone can walk in"
            Icon={Globe}
            selected={access === "public"}
            onPress={() => {
              setAccess("public");
              clearError("accessNote");
            }}
          />
          <AccessOption
            title="Private"
            subtitle="Needs a membership or access"
            Icon={Lock}
            selected={access === "private"}
            onPress={() => setAccess("private")}
          />
        </View>
        {access === "private" ? (
          <Input
            label="Who can get in?"
            value={accessNote}
            onChangeText={(v) => {
              setAccessNote(v);
              if (v.trim()) clearError("accessNote");
            }}
            error={errors.accessNote}
            maxLength={120}
            placeholder="e.g. WeWork members, Engineering students"
            containerStyle={styles.gap}
          />
        ) : null}
      </>
    );
  } else if (step === 1) {
    const amenityCount = [wifi, outlets, foodDrink, whiteboards, groupWork].filter(Boolean).length;
    body = (
      <>
        <VibePicker label="Noise" choices={NOISE_CHOICES} value={noise} onChange={setNoise} />
        <VibePicker label="Lighting" choices={LIGHTING_CHOICES} value={lighting} onChange={setLighting} />
        <VibePicker label="Seating" choices={TABLES_CHOICES} value={tables} onChange={setTables} />
        <Text style={[styles.label, styles.gapLg]}>What's there? · {amenityCount} picked</Text>
        <View style={styles.amenityRow}>
          <AmenityCard title="Wi-Fi" subtitle="Free and reliable" Icon={Wifi} selected={wifi} onToggle={() => setWifi((v) => !v)} />
          <AmenityCard title="Outlets" subtitle="Power at the tables" Icon={Plug} selected={outlets} onToggle={() => setOutlets((v) => !v)} />
        </View>
        <View style={styles.amenityRow}>
          <AmenityCard title="Food & drink" subtitle="Allowed inside" Icon={Coffee} selected={foodDrink} onToggle={() => setFoodDrink((v) => !v)} />
          <AmenityCard title="Whiteboards" subtitle="For working things out" Icon={Presentation} selected={whiteboards} onToggle={() => setWhiteboards((v) => !v)} />
        </View>
        <AmenityCard wide title="Group work friendly" subtitle="Talking won't get you shushed" Icon={Users} selected={groupWork} onToggle={() => setGroupWork((v) => !v)} />
        <Input
          label="Anything else? (optional)"
          value={description}
          onChangeText={setDescription}
          multiline
          textAlignVertical="top"
          inputStyle={{ minHeight: 84 }}
          placeholder="Best seats, busy times, the good bathroom…"
          containerStyle={styles.gapLg}
        />
      </>
    );
  } else if (step === 2) {
    body = (
      <>
        <Text style={styles.label}>Hours</Text>
        <View style={styles.segment}>
          {(
            [
              ["unsure", "Not sure"],
              ["always", "Open 24h"],
              ["set", "Set hours"],
            ] as const
          ).map(([value, label]) => (
            <Pressable
              key={value}
              onPress={() => {
                setHoursMode(value);
                setHoursPicker(null);
              }}
              style={[styles.segmentItem, hoursMode === value && styles.segmentItemOn]}
            >
              <Text style={[styles.segmentText, hoursMode === value && styles.segmentTextOn]}>{label}</Text>
            </Pressable>
          ))}
        </View>
        {hoursMode === "set" ? (
          <>
            <TimeSelectRow
              label="Opens"
              value={openTime}
              fallbackHour={8}
              open={Platform.OS === "ios" || hoursPicker === "open"}
              onToggle={() => setHoursPicker((c) => (c === "open" ? null : "open"))}
              onChange={setOpenTime}
            />
            <TimeSelectRow
              label="Closes"
              value={closeTime}
              fallbackHour={22}
              open={Platform.OS === "ios" || hoursPicker === "close"}
              onToggle={() => setHoursPicker((c) => (c === "close" ? null : "close"))}
              onChange={setCloseTime}
            />
          </>
        ) : (
          <Text style={styles.hint}>
            {hoursMode === "unsure"
              ? "That's fine. People can add hours later."
              : "Shown as open around the clock."}
          </Text>
        )}

        {isEdit ? null : (
          <>
        <View style={[styles.labelRow, styles.gapLg]}>
          <Text style={styles.label}>Photo</Text>
          {errors.photo ? <Text style={styles.errorInline}>{errors.photo}</Text> : null}
        </View>
        {photoUri ? (
          <View style={styles.photoPreview}>
            <Image source={{ uri: photoUri }} style={styles.photoPreviewImage} />
            {photo?.kind === "map" ? (
              <View style={styles.coverTag}>
                <Text style={styles.coverTagText}>Map cover · swap for a real photo anytime</Text>
              </View>
            ) : null}
            <Pressable style={styles.photoChange} onPress={() => setPhoto(null)} hitSlop={8}>
              <X size={16} color="#fff" strokeWidth={2.6} />
            </Pressable>
          </View>
        ) : (
          <View style={[styles.photoOptions, errors.photo ? styles.errorBorderSoft : null]}>
            <PhotoOption Icon={Camera} title="Take one now" subtitle="Best if you're there" onPress={() => void takePhoto()} />
            <PhotoOption
              Icon={ImagePlus}
              title="Choose from my photos"
              subtitle="From your camera roll"
              onPress={() => void choosePhoto()}
              last={!pin || Platform.OS === "web"}
            />
            {pin && Platform.OS !== "web" ? (
              <PhotoOption
                Icon={MapIcon}
                title="Use a map cover for now"
                subtitle="Not at the spot? Add a real photo later"
                onPress={useMapCover}
                last
              />
            ) : null}
          </View>
        )}

        <View style={[styles.labelRow, styles.gapLg]}>
          <Text style={styles.label}>Your rating</Text>
          {errors.rating ? <Text style={styles.errorInline}>{errors.rating}</Text> : null}
        </View>
        <View style={styles.stars}>
          {[1, 2, 3, 4, 5].map((n) => (
            <Pressable
              key={n}
              hitSlop={6}
              onPress={() => {
                setRating(n);
                clearError("rating");
              }}
            >
              <Star size={34} color={n <= rating ? Colors.accent : "#ccc"} fill={n <= rating ? Colors.accent : "transparent"} strokeWidth={2} />
            </Pressable>
          ))}
        </View>
        <Input
          label="A few words (optional)"
          value={review}
          onChangeText={setReview}
          multiline
          textAlignVertical="top"
          inputStyle={{ minHeight: 72 }}
          placeholder="What's it like to study here?"
          containerStyle={styles.gap}
        />
          </>
        )}
      </>
    );
  } else {
    const amenities = [
      wifi && "Wi-Fi",
      outlets && "Outlets",
      foodDrink && "Food & drink",
      whiteboards && "Whiteboards",
      groupWork && "Group work",
    ].filter(Boolean) as string[];
    const hoursText =
      hoursMode === "set"
        ? `${formatTimeLabel(openTime, 8)} – ${formatTimeLabel(closeTime, 22)}`
        : hoursMode === "always"
          ? "Open 24 hours"
          : "Not sure yet";
    body = (
      <>
        {(isEdit ? (typeof editSpot?.image_url === "string" ? editSpot.image_url : null) : photoUri) ? (
          <View style={styles.reviewHero}>
            <Image
              source={{ uri: (isEdit ? (editSpot?.image_url as string) : photoUri) as string }}
              style={styles.reviewHeroImage}
            />
          </View>
        ) : null}
        <ReviewCard title="Where" onEdit={() => editSection(0)}>
          <Text style={styles.reviewMain}>{fullName}</Text>
          <Text style={styles.reviewSub}>{address}</Text>
          <View style={styles.reviewChips}>
            <Chip icon={access === "private" ? <Lock size={12} color={Colors.primary} /> : <Globe size={12} color={Colors.primary} />}>
              {access === "private" ? `Private · ${accessNote.trim()}` : "Public"}
            </Chip>
          </View>
        </ReviewCard>
        <ReviewCard title="What it's like" onEdit={() => editSection(1)}>
          <View style={styles.reviewChips}>
            <Chip>{noise === "Variable" ? "Noise varies" : noise}</Chip>
            <Chip>{lighting} light</Chip>
            <Chip>{tables} seating</Chip>
            {amenities.map((a) => (
              <Chip key={a}>{a}</Chip>
            ))}
          </View>
          {description.trim() ? <Text style={[styles.reviewSub, styles.gapSm]}>{description.trim()}</Text> : null}
        </ReviewCard>
        <ReviewCard title={isEdit ? "Hours" : "Hours, photo and rating"} onEdit={() => editSection(2)}>
          <Text style={styles.reviewMain}>{hoursText}</Text>
          {isEdit ? null : (
            <>
              <View style={[styles.stars, styles.gapSm]}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star key={n} size={18} color={n <= rating ? Colors.accent : "#ccc"} fill={n <= rating ? Colors.accent : "transparent"} />
                ))}
              </View>
              {review.trim() ? <Text style={styles.reviewSub}>"{review.trim()}"</Text> : null}
            </>
          )}
        </ReviewCard>
      </>
    );
  }

  const copy =
    isEdit && step === 2
      ? { title: "Hours", subtitle: "When is it open? Leave it if you're not sure." }
      : isEdit && step === FORM_STEPS
        ? { title: "Look good?", subtitle: "Tap Edit on anything you want to change, then save." }
        : STEP_COPY[step];
  const progress = Math.min(1, (step + 1) / (FORM_STEPS + 1));
  const continueLabel =
    step === FORM_STEPS ? (isEdit ? "Save changes" : "Publish spot") : fromReview ? "Save and review" : step === FORM_STEPS - 1 ? "Review" : "Continue";

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <AppConfirmModal
        visible={!!duplicateSpot}
        title="Already on Study Spotr"
        message={`${duplicateSpot?.name ?? "This spot"} is already listed here. You can view it, edit it, or add yours anyway.`}
        onCancel={() => setDuplicateSpot(null)}
        actions={[
          {
            label: "View spot",
            onPress: () => {
              const spot = duplicateSpot;
              setDuplicateSpot(null);
              if (spot) openSpot(spot);
            },
          },
          ...(duplicateSpot?.created_by_id && duplicateSpot.created_by_id === user?.id
            ? [
                {
                  label: "Edit spot",
                  variant: "secondary" as const,
                  onPress: () => {
                    const spot = duplicateSpot;
                    setDuplicateSpot(null);
                    if (spot) editExisting(spot);
                  },
                },
              ]
            : []),
          {
            label: "Create anyway",
            variant: "secondary" as const,
            onPress: () => {
              setDuplicateSpot(null);
              void publish(true);
            },
          },
        ]}
      />
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <View style={styles.headerRow}>
          <Pressable onPress={goBack} disabled={publishing} style={styles.backCircle} accessibilityRole="button" accessibilityLabel={step === 0 ? "Cancel" : "Back"}>
            <ArrowLeft size={20} color={Colors.dark} strokeWidth={2.4} />
          </Pressable>
          <View style={styles.headerCenter}>
            <Text style={styles.headerTitle}>{isEdit ? "Edit spot" : "Add a spot"}</Text>
            <Text style={styles.headerStep}>
              {step < FORM_STEPS ? `Step ${step + 1} of ${FORM_STEPS}` : "Final check"}
            </Text>
          </View>
          <View style={styles.headerSpacer} />
        </View>
        <SmoothProgressBar progress={progress} />
      </View>

      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <FadeInUp replayKey={step}>
          <Text style={styles.title}>{copy.title}</Text>
          <Text style={styles.subtitle}>{copy.subtitle}</Text>
          {body}
        </FadeInUp>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom - 16, 16) }]}>
        <View style={styles.footerBack}>
          <Button label={step === 0 && !fromReview ? "Cancel" : "Back"} variant="outline" fullWidth onPress={goBack} />
        </View>
        <View style={styles.footerContinue}>
          <Button
            label={continueLabel}
            variant={step === FORM_STEPS ? "accent" : "default"}
            fullWidth
            loading={publishing}
            disabled={publishing}
            onPress={goNext}
          />
        </View>
      </View>

    </KeyboardAvoidingView>
  );
}

function getName(spot: StudySpot, fallback: string) {
  return (typeof spot.name === "string" && spot.name.trim()) || fallback;
}

function AccessOption({
  title,
  subtitle,
  Icon,
  selected,
  onPress,
}: {
  title: string;
  subtitle: string;
  Icon: typeof Globe;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={[styles.accessCard, selected ? styles.accessCardOn : styles.accessCardOff]}>
      <View style={styles.accessTop}>
        <Icon size={20} color={selected ? Colors.primary : "#9A9A9A"} strokeWidth={2.1} />
        <View style={[styles.radio, selected && styles.radioOn]}>{selected ? <View style={styles.radioDot} /> : null}</View>
      </View>
      <Text style={styles.accessTitle}>{title}</Text>
      <Text style={styles.accessSub}>{subtitle}</Text>
    </Pressable>
  );
}

function PhotoOption({
  Icon,
  title,
  subtitle,
  onPress,
  last,
}: {
  Icon: typeof Camera;
  title: string;
  subtitle: string;
  onPress: () => void;
  last?: boolean;
}) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.photoOption, !last && styles.photoOptionDivider, pressed && styles.pressed]}>
      <View style={styles.photoOptionIcon}>
        <Icon size={20} color={Colors.primary} strokeWidth={2.1} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.photoOptionTitle}>{title}</Text>
        <Text style={styles.photoOptionSub}>{subtitle}</Text>
      </View>
    </Pressable>
  );
}

function ReviewCard({ title, onEdit, children }: { title: string; onEdit: () => void; children: ReactNode }) {
  return (
    <View style={styles.reviewCard}>
      <View style={styles.reviewCardHead}>
        <Text style={styles.reviewCardTitle}>{title}</Text>
        <Pressable onPress={onEdit} hitSlop={8} style={styles.editLink}>
          <Pencil size={13} color={Colors.primary} strokeWidth={2.4} />
          <Text style={styles.editText}>Edit</Text>
        </Pressable>
      </View>
      {children}
    </View>
  );
}

function Chip({ children, icon }: { children: ReactNode; icon?: ReactNode }) {
  return (
    <View style={styles.chip}>
      {icon}
      <Text style={styles.chipText} numberOfLines={1}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.light },
  header: { paddingHorizontal: 22, paddingBottom: 10, gap: 14 },
  headerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  backCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: "#E8E8E8",
    alignItems: "center",
    justifyContent: "center",
  },
  headerCenter: { flex: 1, alignItems: "center" },
  headerTitle: { fontFamily: Fonts.gabarito.semiBold, fontSize: 18, color: Colors.dark },
  headerStep: { fontFamily: Fonts.instrument.regular, fontSize: 13, color: "#888", marginTop: 2 },
  headerSpacer: { width: 44, height: 44 },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: 24, paddingTop: 16, paddingBottom: 28 },
  title: { fontSize: 32, fontFamily: Fonts.gabarito.bold, color: Colors.dark, marginBottom: 6 },
  subtitle: { fontFamily: Fonts.instrument.regular, fontSize: 16, color: "#666", marginBottom: 20, lineHeight: 22 },
  label: { fontFamily: Fonts.gabarito.medium, fontSize: 14, color: "#555", marginBottom: 8 },
  labelRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  hint: { fontFamily: Fonts.instrument.regular, fontSize: 14, color: "#777", marginTop: 4 },
  muted: { fontFamily: Fonts.instrument.regular, fontSize: 14, color: "#777", textAlign: "center" },
  gapSm: { marginTop: 8 },
  gap: { marginTop: 16 },
  gapLg: { marginTop: 24 },
  errorText: { fontFamily: Fonts.instrument.medium, fontSize: 13, color: "#DC2626", marginTop: 6 },
  errorInline: { fontFamily: Fonts.instrument.medium, fontSize: 13, color: "#DC2626", marginBottom: 8 },
  errorBorder: { borderColor: "#DC2626", borderWidth: 1.5 },
  errorBorderSoft: { borderColor: "#F3A3A3" },

  mapWrap: {
    marginTop: 14,
    height: MAP_HEIGHT,
    borderRadius: 18,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#E0E0E0",
    backgroundColor: "#EAEAEA",
  },
  mapWeb: { flex: 1, alignItems: "center", justifyContent: "center", padding: 16 },
  mapHint: {
    position: "absolute",
    left: 10,
    right: 10,
    bottom: 10,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.94)",
    alignSelf: "center",
  },
  mapHintText: { fontFamily: Fonts.instrument.medium, fontSize: 12, color: Colors.dark, textAlign: "center" },
  pin: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: Colors.accent,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 3,
    borderColor: "#fff",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.28,
    shadowRadius: 3,
    elevation: 6,
  },
  placeList: {
    marginTop: 8,
    backgroundColor: "#fff",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E6E6E6",
    overflow: "hidden",
  },
  placeRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  placeRowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#E2E2E2" },
  placeRowPressed: { backgroundColor: "#F0F5FA" },
  placeIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#E8F0F8",
    alignItems: "center",
    justifyContent: "center",
  },
  placeText: { flex: 1, minWidth: 0 },
  placeTitle: { fontFamily: Fonts.gabarito.medium, fontSize: 16, color: Colors.dark },
  placeSubtitle: { fontFamily: Fonts.instrument.regular, fontSize: 13, color: "#777", marginTop: 1 },
  placeEmpty: { fontFamily: Fonts.instrument.regular, fontSize: 14, color: "#666", flex: 1 },
  suggestion: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: "#E8F0F8",
    maxWidth: "100%",
  },
  suggestionText: { fontFamily: Fonts.gabarito.medium, fontSize: 14, color: Colors.primary, flexShrink: 1 },

  accessRow: { flexDirection: "row", gap: 10 },
  accessCard: { flex: 1, borderRadius: 16, padding: 14, borderWidth: 1.5, backgroundColor: "#fff" },
  accessCardOn: { borderColor: Colors.primary, backgroundColor: "#F2F7FC" },
  accessCardOff: { borderColor: "#E2E2E2" },
  accessTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 10 },
  accessTitle: { fontFamily: Fonts.gabarito.semiBold, fontSize: 16, color: Colors.dark },
  accessSub: { fontFamily: Fonts.instrument.regular, fontSize: 13, color: "#777", marginTop: 2, lineHeight: 17 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: "#CFCFCF", alignItems: "center", justifyContent: "center" },
  radioOn: { borderColor: Colors.primary },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: Colors.primary },

  amenityRow: { flexDirection: "row", gap: 10, marginBottom: 10 },

  segment: {
    flexDirection: "row",
    backgroundColor: "#ECECEC",
    borderRadius: 14,
    padding: 3,
    marginBottom: 8,
  },
  segmentItem: { flex: 1, paddingVertical: 10, borderRadius: 11, alignItems: "center" },
  segmentItemOn: { backgroundColor: Colors.primary },
  segmentText: { fontFamily: Fonts.gabarito.medium, fontSize: 14, color: "#666" },
  segmentTextOn: { color: "#fff" },

  photoOptions: { backgroundColor: "#fff", borderRadius: 18, borderWidth: 1, borderColor: "#E2E2E2", overflow: "hidden" },
  photoOption: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, paddingVertical: 14 },
  photoOptionDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#E5E5E5" },
  photoOptionIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: "#E8F0F8", alignItems: "center", justifyContent: "center" },
  photoOptionTitle: { fontFamily: Fonts.gabarito.semiBold, fontSize: 16, color: Colors.dark },
  photoOptionSub: { fontFamily: Fonts.instrument.regular, fontSize: 13, color: "#777", marginTop: 1 },
  pressed: { backgroundColor: "#F4F4F4" },
  photoPreview: { height: 200, borderRadius: 18, overflow: "hidden", backgroundColor: "#ddd" },
  photoPreviewImage: { width: "100%", height: "100%" },
  coverTag: {
    position: "absolute",
    left: 10,
    bottom: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(25,25,25,0.6)",
  },
  coverTagText: { fontFamily: Fonts.instrument.medium, fontSize: 11, color: "#fff" },
  coverCard: { backgroundColor: "#fff", borderRadius: 18, padding: 12, gap: 12, borderWidth: 1, borderColor: "#E6E6E6" },
  coverMap: { height: MAP_HEIGHT, borderRadius: 14, overflow: "hidden", backgroundColor: "#EAEAEA" },
  // Shadow-free pin: shadows/elevation render as a black box in map snapshots.
  coverPin: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: Colors.accent,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 3,
    borderColor: "#fff",
  },
  coverText: { fontFamily: Fonts.instrument.regular, fontSize: 14, color: "#555", lineHeight: 19 },
  coverBack: { alignSelf: "center", paddingVertical: 4 },
  coverBackText: { fontFamily: Fonts.gabarito.medium, fontSize: 14, color: Colors.primary },
  photoChange: {
    position: "absolute",
    top: 10,
    right: 10,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: "rgba(25,25,25,0.6)",
    alignItems: "center",
    justifyContent: "center",
  },
  stars: { flexDirection: "row", gap: 10 },

  reviewHero: { height: 170, borderRadius: 18, overflow: "hidden", marginBottom: 14, backgroundColor: "#ddd" },
  reviewHeroImage: { width: "100%", height: "100%" },
  reviewCard: {
    backgroundColor: "#fff",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#E6E6E6",
    padding: 16,
    marginBottom: 12,
  },
  reviewCardHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  reviewCardTitle: { fontFamily: Fonts.gabarito.medium, fontSize: 13, color: "#888", letterSpacing: 0.3 },
  editLink: { flexDirection: "row", alignItems: "center", gap: 5 },
  editText: { fontFamily: Fonts.gabarito.semiBold, fontSize: 14, color: Colors.primary },
  reviewMain: { fontFamily: Fonts.gabarito.semiBold, fontSize: 18, color: Colors.dark },
  reviewSub: { fontFamily: Fonts.instrument.regular, fontSize: 14, color: "#666", marginTop: 3, lineHeight: 19 },
  reviewChips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "#F1F4F8",
    maxWidth: "100%",
  },
  chipText: { fontFamily: Fonts.gabarito.semiBold, fontSize: 12, color: Colors.primary, flexShrink: 1 },

  footer: { flexDirection: "row", alignItems: "center", paddingHorizontal: 24, paddingTop: 14, gap: 10, backgroundColor: Colors.light },
  footerBack: { flex: 1 },
  footerContinue: { flex: 2 },


  liveScreen: { paddingHorizontal: 24, justifyContent: "space-between" },
  liveBody: { flex: 1, alignItems: "center", justifyContent: "center" },
  liveCardWrap: { width: "88%", transform: [{ rotate: "-2deg" }] },
  liveTape: {
    position: "absolute",
    top: -12,
    alignSelf: "center",
    width: 96,
    height: 26,
    borderRadius: 3,
    backgroundColor: "rgba(143,167,232,0.85)",
    zIndex: 2,
    transform: [{ rotate: "3deg" }],
  },
  liveCard: {
    backgroundColor: "#fff",
    borderRadius: 20,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.12,
    shadowRadius: 18,
    elevation: 8,
  },
  liveImage: { width: "100%", height: 210 },
  liveImageEmpty: { backgroundColor: "#E8F0F8" },
  liveCardText: { padding: 16, gap: 6 },
  liveSpotName: { fontFamily: Fonts.gabarito.bold, fontSize: 22, color: Colors.dark },
  liveAddressRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  liveAddress: { fontFamily: Fonts.instrument.regular, fontSize: 14, color: "#777", flexShrink: 1 },
  privateTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    alignSelf: "flex-start",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "#F1F4F8",
    maxWidth: "100%",
  },
  privateTagText: { fontFamily: Fonts.gabarito.semiBold, fontSize: 12, color: Colors.primary, flexShrink: 1 },
  liveBadge: {
    marginTop: 28,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#16a34a",
    alignItems: "center",
    justifyContent: "center",
  },
  liveTitle: { fontFamily: Fonts.gabarito.bold, fontSize: 34, color: Colors.dark, marginTop: 12, textAlign: "center" },
  liveSubtitle: {
    fontFamily: Fonts.instrument.regular,
    fontSize: 16,
    color: "#666",
    marginTop: 6,
    textAlign: "center",
    lineHeight: 22,
    paddingHorizontal: 12,
  },
  liveActions: { gap: 10 },
  liveRow: { flexDirection: "row", gap: 10 },
});
