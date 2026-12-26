# Recalculate the light and rebuild the page. Usage: sh build/all.sh [light rays per point]
D=$HOME/open-cambridge-overnight/notes/demo
clang++ -O3 -mcpu=native -ffast-math -std=c++20 build/bake.cpp -o $D/bake 2>&1 | grep error
nice $D/bake $D/raw $D/out ${1:-100} | grep -E "done|turned" | head -${2:-40} && node build/pack.mjs $D/out $HOME/open-cambridge-overnight/notes/sources data | tail -1; sh build/page.sh
