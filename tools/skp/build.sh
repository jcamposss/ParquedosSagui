#!/bin/sh
FW="/Applications/SketchUp 2027/SketchUp.app/Contents/Frameworks"
clang -O2 -o skpexport skpexport.c -F "$FW" -framework SketchUpAPI -Wl,-rpath,"$FW"
