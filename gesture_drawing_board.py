import cv2
import numpy as np
import mediapipe as mp
import pyautogui
import math
import time

def distance(p1,p2,w,h):
    x1,x2 = int(p1.x*w),int(p2.x*h)
    y1,y2 = int(p1.y*w),int(p2.y*h)
    dist = math.hypot(x1-x2,y1-y2)
    return dist

mp_hand = mp.solutions.hands
mp_draw = mp.solutions.drawing_utils

hand = mp_hand.Hands(
    max_num_hands = 1,
    min_detection_confidence = 0.7,
    min_tracking_confidence = 0.7
)
cap = cv2.VideoCapture(0)
_,frame = cap.read()
board = np.zeros_like(frame).astype('uint8')
blue = cv2.imread('./blue.png')
green = cv2.imread('./green.png')
pink = cv2.imread('./pink.png')
eraser = cv2.imread('./eraser.png')
h,w,_ = frame.shape
blue = cv2.resize(blue,(w,int((0.2)*h)))
green = cv2.resize(green,(w,int((0.2)*h)))
pink = cv2.resize(pink,(w,int((0.2)*h)))
eraser = cv2.resize(eraser,(w,int((0.2)*h)))
colour = blue
color_h,color_w,_ = blue.shape
drawing_colors = (255,0,0)
x1,y1 = 0,0
alpha = 0.15
last_time = time.time()
click_delay = 0.1
font_size = 6
while(cap.isOpened()):
    ret,frame = cap.read()
    if not ret:
        break
    rgb_frame = cv2.cvtColor(frame,cv2.COLOR_BGR2RGB)
    results = hand.process(rgb_frame)
    if results.multi_hand_landmarks:
        for hand_landmark in results.multi_hand_landmarks:
            lm = hand_landmark.landmark
            mp_draw.draw_landmarks(
                frame,
                hand_landmark,
                mp_hand.HAND_CONNECTIONS
                )
            #fingers
            thumb = lm[4]
            index = lm[8]
            middle = lm[12]
            ring = lm[16]
            little = lm[20]

            index_up = lm[8].y<lm[6].y
            middle_up = lm[12].y<lm[10].y
            ring_up = lm[16].y<lm[14].y
            little_up = lm[20].y<lm[18].y

            current_time = time.time()
            if(distance(thumb,index,w,h)<100):
                last_time = current_time
                x,y = int(index.x*w),int(index.y*h)
                segment = 100
                if(2<x<segment and 3<y<91):
                    drawing_colors = (255,0,0)
                    colour = blue
                elif(2*segment<x<3*segment and 3<y<91):
                    drawing_colors = (203, 192, 255)
                    colour = pink
                elif(3*segment<x<4*segment and 3<y<91):
                    drawing_colors = (0,255,0)
                    colour = green
                elif(4*segment<x<5*segment and 3<y<91):
                    drawing_colors = (0,0,0)
                    colour = eraser
                else:
                    active = False
            if(index_up and middle_up and ring_up and little_up):
                dist = distance(thumb,little,h,w)
                dist = np.clip(dist,40,200 )
                if 40<=dist<=200:
                    font_size = int(dist/8)#assumed that the diff = 200-40 = 160 and mapped the 1 to 20 ranged font size with the 40 to 200 ranged distance between the littl and the thumb so 160/20
                    x1,y1 = 0,0
            if(index_up and not middle_up and not ring_up):
                x2,y2 = int(index.x*w),int(index.y*h)
                if(x1 == 0 and y1 == 0):
                    x1,y1 = x2,y2
                else:
                    smooth_x = int(x1+(x2-x1)*alpha)
                    smooth_y = int(y1+(y2-y1)*alpha)
                    if(y2>color_h):
                        cv2.line(board,(x1,y1),(smooth_x,smooth_y),drawing_colors,font_size)
                    else:
                        cv2.circle(board,(x2,y2),4,(0,255,0),-1)
                    x1,y1 = smooth_x,smooth_y
            elif(index_up and middle_up and not ring_up):
                x1,y1 = 0,0
            elif (index_up and middle_up and ring_up and not little_up):
                cv2.circle(board,(int(index.x*w),int(index.y*h)),30,(0,0,0),-1)
    board[0:color_h,0:color_w] = colour
    cv2.putText(frame,f'{font_size}',(10,40),cv2.FONT_HERSHEY_SIMPLEX,1,(0,255,0),2)
    cv2.imshow('frame',frame)
    cv2.imshow('board',board)
    if cv2.waitKey(1) & 0xFF == ord('q'):
        break
cap.release()
cv2.destroyAllWindows()
