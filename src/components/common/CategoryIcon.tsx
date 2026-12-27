import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { CategoryColors, Radius } from '../../theme';
import { Category } from '../../types';

const CATEGORY_ICON_MAP: Record<Category, keyof typeof Feather.glyphMap> = {
  Food: 'coffee',
  Grocery: 'shopping-cart',
  Travel: 'navigation',
  Shopping: 'shopping-bag',
  Entertainment: 'film',
  Rent: 'home',
  Utilities: 'zap',
  Others: 'grid',
};

interface CategoryIconProps {
  category: Category;
  size?: number;
}

export const CategoryIcon: React.FC<CategoryIconProps> = ({ category, size = 40 }) => {
  const accent = CategoryColors[category] ?? CategoryColors.Others;
  const iconName = CATEGORY_ICON_MAP[category] ?? 'grid';

  return (
    <View
      style={[
        styles.container,
        {
          width: size,
          height: size,
          borderRadius: Radius.md,
          backgroundColor: `${accent}1A`,
        },
      ]}
    >
      <Feather name={iconName} size={Math.round(size * 0.45)} color={accent} />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
