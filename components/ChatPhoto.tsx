import { Image } from "expo-image";
import { ImageOff } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Fonts } from "../constants/Fonts";

const WIDTH = 232;
// Keep very tall or very wide photos from taking over the thread.
const MIN_RATIO = 0.75; // height / width
const MAX_RATIO = 1.35;

type Props = {
  url: string | null;
  mine: boolean;
  pending?: boolean;
  onPress?: (url: string) => void;
};

/** A photo bubble in a chat thread. */
export default function ChatPhoto({ url, mine, pending = false, onPress }: Props) {
  const [ratio, setRatio] = useState(1.2);
  const [failed, setFailed] = useState(false);
  const height = Math.round(WIDTH * ratio);

  if (!url || failed) {
    return (
      <View style={[styles.frame, styles.missing, { height: 120 }, mine ? styles.mine : styles.theirs]}>
        <ImageOff size={20} color="#8A8A8A" />
        <Text style={styles.missingText}>Photo unavailable</Text>
      </View>
    );
  }

  return (
    <Pressable
      onPress={() => !pending && onPress?.(url)}
      disabled={pending}
      accessibilityRole="imagebutton"
      accessibilityLabel="Photo"
      style={[styles.frame, { height }, mine ? styles.mine : styles.theirs]}
    >
      <Image
        source={{ uri: url }}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        transition={180}
        cachePolicy="memory-disk"
        onLoad={(e) => {
          const { width, height: h } = e.source;
          if (width > 0 && h > 0) {
            setRatio(Math.min(MAX_RATIO, Math.max(MIN_RATIO, h / width)));
          }
        }}
        onError={() => setFailed(true)}
      />
      {pending ? (
        <View style={styles.pending}>
          <ActivityIndicator color="#ffffff" />
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  frame: {
    width: WIDTH,
    borderRadius: 20,
    overflow: "hidden",
    backgroundColor: "#EAF2FB",
  },
  mine: {
    borderBottomRightRadius: 6,
  },
  theirs: {
    borderBottomLeftRadius: 6,
  },
  pending: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(25,25,25,0.28)",
  },
  missing: {
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "#F2F2F2",
  },
  missingText: {
    fontFamily: Fonts.instrument.medium,
    fontSize: 13,
    color: "#8A8A8A",
  },
});
