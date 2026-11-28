// Entry: polyfills first (Buffer is used by shared code), then Expo Router.
import './src/polyfills';
import 'expo-router/entry';
