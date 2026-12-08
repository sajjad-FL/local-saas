import React from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';
import { useTheme } from '../context/ThemeContext';

// The Quivom logo: the gold house mark (assets/brand/logo.png, rendered from the web's brand.jsx) and the word
export const BRAND_IMAGES = {
  logo: require('../../assets/brand/logo.png'),
  hero: require('../../assets/brand/hero-owner.png'), // from design/quivom-assets/00-hero-composite.png
  hostel: require('../../assets/brand/hostel.png'),
  tuition: require('../../assets/brand/tuition.png'),
  gym: require('../../assets/brand/gym.png'),
  mess: require('../../assets/brand/mess.png'),
};

export default function Logo({ size = 30, wordSize }) {
  const { theme } = useTheme();
  return (
    <View style={styles.row}>
      <Image source={BRAND_IMAGES.logo} style={{ width: size, height: size }} />
      <Text style={[styles.word, { color: theme.colors.text, fontSize: wordSize || size * 0.72 }]}>
        Quivom
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  word: { fontWeight: '800', letterSpacing: -0.4 },
});
