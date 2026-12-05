import { Image } from 'expo-image';
import { useMemo, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import type { Idea } from '@/data/trip';

const TILE = 256;
const MAX_LAT = 85.05112878;
const tileUrl = 'https://tile.openstreetmap.org';
type Point = { x: number; y: number };

function project(latitude: number, longitude: number): Point {
  const lat = Math.max(-MAX_LAT, Math.min(MAX_LAT, latitude)) * Math.PI / 180;
  return { x: (longitude + 180) / 360, y: (1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2 };
}

export function IdeasMap({ ideas }: { ideas: Idea[] }) {
  const pins = useMemo(() => ideas.filter((idea) => {
    const coordinates = idea.coordinates;
    return coordinates && Number.isFinite(coordinates.latitude) && Number.isFinite(coordinates.longitude)
      && Math.abs(coordinates.latitude) <= 90 && Math.abs(coordinates.longitude) <= 180;
  }), [ideas]);
  const [width, setWidth] = useState(0);
  const [selectedId, setSelectedId] = useState<string>();
  const [offset, setOffset] = useState<Point>({ x: 0, y: 0 });
  const [zoomAdjustment, setZoomAdjustment] = useState(0);
  const [failed, setFailed] = useState(false);
  const height = 280;
  const points = pins.map((pin) => project(pin.coordinates!.latitude, pin.coordinates!.longitude));
  const minX = Math.min(...points.map((p) => p.x));
  const maxX = Math.max(...points.map((p) => p.x));
  const minY = Math.min(...points.map((p) => p.y));
  const maxY = Math.max(...points.map((p) => p.y));
  const horizontalFit = Math.max(1, width - 80) / (TILE * Math.max(maxX - minX, 0.000001));
  const verticalFit = (height - 80) / (TILE * Math.max(maxY - minY, 0.000001));
  const fitZoom = points.length <= 1
    ? 13
    : Math.max(1, Math.min(15, Math.floor(Math.log2(Math.min(horizontalFit, verticalFit)))));
  const zoom = Math.max(1, Math.min(18, fitZoom + zoomAdjustment));
  const scale = TILE * 2 ** zoom;
  const center = {
    x: (minX + maxX) / 2 + offset.x / scale,
    y: Math.max(height / 2 / scale, Math.min(1 - height / 2 / scale, (minY + maxY) / 2 + offset.y / scale)),
  };
  const left = center.x * scale - width / 2;
  const top = center.y * scale - height / 2;
  const tiles: React.ReactNode[] = [];
  if (width && points.length) {
    for (let x = Math.floor(left / TILE); x <= Math.floor((left + width) / TILE); x++) {
      for (let y = Math.max(0, Math.floor(top / TILE)); y <= Math.min(2 ** zoom - 1, Math.floor((top + height) / TILE)); y++) {
        const wrappedX = ((x % 2 ** zoom) + 2 ** zoom) % 2 ** zoom;
        tiles.push(
          <Image
            key={`${zoom}/${x}/${y}`}
            source={{
              uri: `${tileUrl}/${zoom}/${wrappedX}/${y}.png`,
              ...(Platform.OS === 'web' ? {} : { headers: { 'User-Agent': 'TravelWise/1.0' } }),
            }}
            cachePolicy="disk"
            onError={() => setFailed(true)}
            style={{ position: 'absolute', left: x * TILE - left, top: y * TILE - top, width: TILE, height: TILE }}
          />
        );
      }
    }
  }
  const selected = pins.find((pin) => pin.id === selectedId);
  const control = (label: string, accessibilityLabel: string, action: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={action}
      style={[styles.control, disabled && styles.disabledControl]}>
      <ThemedText type="smallBold" style={styles.controlText}>{label}</ThemedText>
    </Pressable>
  );
  const panVertical = (amount: number) => {
    const baseY = (minY + maxY) / 2;
    const nextY = Math.max(height / 2 / scale, Math.min(1 - height / 2 / scale, center.y + amount / scale));
    setOffset((previous) => ({ ...previous, y: (nextY - baseY) * scale }));
  };
  return <View style={styles.container}>
    {pins.length > 0 && <>
      <View style={styles.map} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
        {tiles}
        {pins.map((pin, index) => <Pressable key={pin.id} accessibilityRole="button" accessibilityLabel={`Show ${pin.title}`} accessibilityState={{ selected: selectedId === pin.id }} hitSlop={10} onPress={() => setSelectedId(pin.id)} style={[styles.marker, selectedId === pin.id && styles.selectedMarker, { left: points[index].x * scale - left - 12, top: points[index].y * scale - top - 12 }]}><ThemedText style={styles.markerText}>●</ThemedText></Pressable>)}
        <View style={styles.controls}>
          {control('+', 'Zoom in', () => setZoomAdjustment((n) => Math.min(18 - fitZoom, n + 1)), zoom >= 18)}
          {control('−', 'Zoom out', () => setZoomAdjustment((n) => Math.max(1 - fitZoom, n - 1)), zoom <= 1)}
          {control('Fit', 'Fit places', () => { setOffset({ x: 0, y: 0 }); setZoomAdjustment(0); setFailed(false); })}
        </View>
        <View style={styles.pan}>
          {control('↑', 'Pan north', () => panVertical(-80), center.y <= height / 2 / scale)}
          <View style={styles.panRow}>{control('←', 'Pan west', () => setOffset((p) => ({ ...p, x: p.x - 80 })))}{control('→', 'Pan east', () => setOffset((p) => ({ ...p, x: p.x + 80 })))}</View>
          {control('↓', 'Pan south', () => panVertical(80), center.y >= 1 - height / 2 / scale)}
        </View>
        <Pressable accessibilityRole="link" hitSlop={12} onPress={() => Linking.openURL('https://www.openstreetmap.org/copyright')} style={styles.attribution}><ThemedText style={styles.attributionText}>© OpenStreetMap contributors</ThemedText></Pressable>
      </View>
      {failed && <ThemedText type="caption">Some map tiles could not load. Check your connection; the places list is still available.</ThemedText>}
    </>}
    <ThemedText type="caption">{pins.length} of {ideas.length} places are on the map.</ThemedText>
    {pins.length === 0 && <ThemedText type="caption">Add an address to a place to see it here.</ThemedText>}
    {selected && <View style={styles.selected}><ThemedText type="smallBold">{selected.title}</ThemedText><ThemedText type="caption">{selected.address || 'Address not provided'}</ThemedText><Pressable accessibilityRole="link" hitSlop={14} onPress={() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${selected.coordinates!.latitude},${selected.coordinates!.longitude}`)}><ThemedText type="caption">Open directions ↗</ThemedText></Pressable></View>}
  </View>;
}

const styles = StyleSheet.create({
  container: { gap: 8 }, map: { height: 280, overflow: 'hidden', backgroundColor: '#e4e8e3', borderRadius: 10 },
  marker: { position: 'absolute', width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderWidth: 2, borderColor: '#4338ca' }, markerText: { color: '#4338ca', fontSize: 15 },
  selectedMarker: { borderColor: '#d13024', borderWidth: 4, transform: [{ scale: 1.25 }] },
  controlText: { color: '#222' },
  disabledControl: { opacity: 0.5 },
  controls: { position: 'absolute', top: 8, right: 8, gap: 3 }, control: { backgroundColor: '#fff', borderRadius: 4, paddingHorizontal: 8, minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  pan: { position: 'absolute', left: 8, top: 8, alignItems: 'center', gap: 3 }, panRow: { flexDirection: 'row', gap: 3 }, attribution: { position: 'absolute', bottom: 0, right: 0, backgroundColor: '#ffffffee', padding: 3 }, attributionText: { color: '#222', fontSize: 10, lineHeight: 14 }, selected: { gap: 4 },
});
