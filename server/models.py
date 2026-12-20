"""Verified official snapshots; variants are chosen by recipe, never arbitrary paths."""
from . import flash

MODELS={
 flash.ID:{'name':'ACE Music v1 Flash · Q4','revision':flash.REVISION},
 'stable-audio-3-medium':{'name':'Stable Audio 3 Medium','revision':'27b5a21b791b1b033d193a9e1e3ce78493f102f9','steps':8,'guidance':1.0},
 'acestep-v15-turbo':{'name':'ACE-Step 1.5 turbo','revision':'19671f406d603126926c1b7e2adc169acbcade22','steps':8,'guidance':1.0},
 'acestep-v15-sft':{'name':'ACE-Step 1.5 SFT','revision':'c410d249e71ea9385a7b586865e65b1473e1098d','steps':50,'guidance':9.0}
}
