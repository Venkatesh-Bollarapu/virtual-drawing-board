# 🖐️ Virtual Drawing Board using Hand Gestures

## 📌 Overview

This project is a computer vision-based application that allows users to draw on a virtual canvas using hand gestures captured through a webcam. It eliminates the need for physical input devices like a mouse or stylus.

---

## 🚀 Features

* ✨ Real-time hand tracking using MediaPipe
* 🎨 Draw on screen using index finger
* 🖌️ Dynamic brush size based on finger distance
* 🌈 Multiple color selection (Blue, Pink, Green)
* 🧽 Eraser functionality
* 🎯 Smooth drawing using interpolation
* 📷 Live webcam feed with hand landmark visualization

---

## 🛠️ Technologies Used

* Python
* OpenCV
* MediaPipe
* NumPy
* PyAutoGUI

---

## 📂 Project Structure

```
├── main.py
├── blue.png
├── green.png
├── pink.png
├── eraser.png
├── README.md
├── requirements.txt
```

---

## ⚙️ Installation

### 1. Clone the repository

```
git clone https://github.com/your-username/virtual-drawing-board.git
cd virtual-drawing-board
```

### 2. Install dependencies

```
pip install -r requirements.txt
```

---

## ▶️ Usage

```
python main.py
```

---

## 🧠 How It Works

* MediaPipe detects hand landmarks in real-time
* Finger positions are analyzed to detect gestures
* Index finger movement is used for drawing
* Distance between fingers controls brush size
* Specific gestures trigger color selection and eraser

---

## 🎮 Controls

* ☝️ Index finger up → Draw
* ✌️ Index + Middle → Pause drawing
* 🤏 Thumb + Index close → Select color
* 🖐️ All fingers up → Adjust brush size
* ✋ Gesture → Erase

---

## 🔥 Future Improvements

* Add gesture-based shape drawing
* Save drawings as images
* Add undo/redo functionality
* Improve UI/UX

---

## 🙌 Acknowledgements

* MediaPipe by Google
* OpenCV community

---

## 📧 Contact

Feel free to connect for collaboration or suggestions!

